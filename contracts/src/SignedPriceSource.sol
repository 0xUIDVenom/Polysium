// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource, PriceStatus} from "./IPriceSource.sol";
import {Ownable2Step} from "./Ownable2Step.sol";

/// @notice Fallback. Disabled until a queued enable executes. A missing signature retries; it does not refund.
contract SignedPriceSource is IPriceSource, Ownable2Step {
    uint256 public constant MAX_SIGNERS = 16;
    uint32 public constant MAX_AGE = 30 minutes;
    uint32 public constant DELAY = 24 hours;
    uint8 public constant KIND = 2;

    bool public enabled;
    uint8 public threshold;
    uint32 public maxAge = 10 minutes;
    mapping(address => bool) public isSigner;
    address[] public signers;

    struct Pending {
        uint64 readyAt;
        bool enabledNext;
        bool exists;
    }

    Pending private _enable;

    event SignerSet(address indexed signer, bool allowed);
    event ThresholdSet(uint8 threshold);
    event EnabledSet(bool enabled);
    event ActionQueued(bytes32 indexed id, bytes32 indexed tag, uint64 readyAt);
    event ActionExecuted(bytes32 indexed id, bytes32 indexed tag);

    error BadSigner();
    error Timelocked();

    bytes32 internal constant TAG_ENABLE = keccak256("setEnabled");
    bytes32 internal constant ENABLE_ID = keccak256("setEnabled");

    function kind() external pure returns (uint8) {
        return KIND;
    }

    function setSigner(address signer, bool allowed) external onlyOwner {
        if (signer == address(0) || allowed == isSigner[signer]) revert BadSigner();
        if (allowed) {
            if (signers.length == MAX_SIGNERS) revert BadSigner();
            isSigner[signer] = true;
            signers.push(signer);
        } else {
            isSigner[signer] = false;
            uint256 last = signers.length - 1;
            for (uint256 i; i < signers.length; i++) {
                if (signers[i] == signer) {
                    signers[i] = signers[last];
                    signers.pop();
                    break;
                }
            }
        }
        if (enabled && signers.length < threshold) revert BadSigner();
        emit SignerSet(signer, allowed);
    }

    function setThreshold(uint8 next) external onlyOwner {
        if (next == 0 || (enabled && signers.length < next)) revert BadSigner();
        threshold = next;
        emit ThresholdSet(next);
    }

    function setMaxAge(uint32 next) external onlyOwner {
        if (next == 0 || next > MAX_AGE) revert BadSigner();
        maxAge = next;
    }

    function queueSetEnabled(bool next) external onlyOwner {
        _enable = Pending(uint64(block.timestamp + DELAY), next, true);
        emit ActionQueued(ENABLE_ID, TAG_ENABLE, uint64(block.timestamp + DELAY));
    }

    function executeSetEnabled() external {
        if (!_enable.exists || block.timestamp < _enable.readyAt) revert Timelocked();
        bool next = _enable.enabledNext;
        delete _enable;
        if (next && (threshold == 0 || signers.length < threshold)) revert BadSigner();
        enabled = next;
        emit ActionExecuted(ENABLE_ID, TAG_ENABLE);
        emit EnabledSet(next);
    }

    function signerCount() external view returns (uint256) {
        return signers.length;
    }

    function snapshot(bytes32) external view returns (bytes memory) {
        address[] memory who = signers;
        return abi.encode(enabled, threshold, maxAge, who);
    }

    function quote(bytes memory params, bytes32 assetId, uint32 lock, uint32 window, bytes calldata data)
        external
        view
        returns (uint8, uint256, uint256)
    {
        (bool enabled_, uint8 threshold_, uint32 maxAge_, address[] memory who) =
            abi.decode(params, (bool, uint8, uint32, address[]));
        if (!enabled_ || threshold_ == 0 || data.length == 0) return (PriceStatus.RETRY, 0, 0);
        (uint256 startPrice, bytes[] memory startSigs, uint256 endPrice, bytes[] memory endSigs) =
            abi.decode(data, (uint256, bytes[], uint256, bytes[]));
        if (startPrice == 0 || endPrice == 0) return (PriceStatus.RETRY, 0, 0);
        uint32 startStamp = lock + window;
        uint32 endStamp = lock + window * 2;
        if (!_signed(who, threshold_, maxAge_, assetId, startPrice, startStamp, startSigs)) return (PriceStatus.RETRY, 0, 0);
        if (!_signed(who, threshold_, maxAge_, assetId, endPrice, endStamp, endSigs)) return (PriceStatus.RETRY, 0, 0);
        return (PriceStatus.OK, startPrice, endPrice);
    }

    function _signed(
        address[] memory who,
        uint8 threshold_,
        uint32 maxAge_,
        bytes32 assetId,
        uint256 price,
        uint32 stamp,
        bytes[] memory signatures
    ) internal view returns (bool) {
        if (signatures.length < threshold_) return false;
        if (block.timestamp < stamp || block.timestamp - stamp > maxAge_) return false;
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19Ethereum Signed Message:\n32",
                keccak256(abi.encode(block.chainid, address(this), assetId, price, stamp))
            )
        );
        uint256 valid;
        address[] memory seen = new address[](signatures.length);
        for (uint256 i; i < signatures.length && valid < threshold_; i++) {
            address signer = _recover(digest, signatures[i]);
            if (!_listed(who, signer)) continue;
            bool duplicate;
            for (uint256 j; j < valid; j++) {
                if (seen[j] == signer) duplicate = true;
            }
            if (duplicate) continue;
            seen[valid] = signer;
            valid++;
        }
        return valid >= threshold_;
    }

    function _listed(address[] memory who, address signer) internal pure returns (bool) {
        if (signer == address(0)) return false;
        for (uint256 i; i < who.length; i++) {
            if (who[i] == signer) return true;
        }
        return false;
    }

    function _recover(bytes32 digest, bytes memory signature) internal pure returns (address) {
        if (signature.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 32))
            s := mload(add(signature, 64))
            v := byte(0, mload(add(signature, 96)))
        }
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        return ecrecover(digest, v, r, s);
    }
}
