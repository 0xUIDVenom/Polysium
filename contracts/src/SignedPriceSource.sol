// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource, PriceStatus} from "./IPriceSource.sol";
import {Ownable2Step} from "./Ownable2Step.sol";

/// @notice Fallback. Disabled until a queued enable executes. A missing signature retries; it does not refund.
contract SignedPriceSource is IPriceSource, Ownable2Step {
    uint256 public constant MAX_SIGNERS = 16;
    uint32 public constant MAX_AGE = 30 minutes;
    uint32 public constant DELAY = 24 hours;
    uint32 public constant GRACE = 7 days;
    uint8 public constant KIND = 2;

    bool public enabled;
    uint8 public threshold;
    uint32 public maxAge = 10 minutes;
    mapping(address => bool) public isSigner;
    address[] public signers;

    struct Pending {
        uint64 readyAt;
        bytes32 tag;
        bytes payload;
        bool exists;
    }

    mapping(bytes32 => Pending) private _pending;

    event SignerSet(address indexed signer, bool allowed);
    event ThresholdSet(uint8 threshold);
    event EnabledSet(bool enabled);
    event ActionQueued(bytes32 indexed id, bytes32 indexed tag, uint64 readyAt);
    event ActionExecuted(bytes32 indexed id, bytes32 indexed tag);
    event ActionCancelled(bytes32 indexed id, bytes32 indexed tag);

    error BadSigner();
    error Timelocked();

    bytes32 internal constant TAG_ENABLE = keccak256("setEnabled");
    bytes32 internal constant TAG_SIGNER = keccak256("setSigner");
    bytes32 internal constant TAG_THRESHOLD = keccak256("setThreshold");
    bytes32 internal constant TAG_AGE = keccak256("setMaxAge");
    bytes32 internal constant ENABLE_ID = keccak256("setEnabled");

    function kind() external pure returns (uint8) {
        return KIND;
    }

    function queueSetSigner(address signer, bool allowed) external onlyOwner {
        if (signer == address(0) || allowed == isSigner[signer]) revert BadSigner();
        if (allowed && signers.length == MAX_SIGNERS) revert BadSigner();
        _queue(keccak256(abi.encode(TAG_SIGNER, signer)), TAG_SIGNER, abi.encode(signer, allowed));
    }

    function executeSetSigner(address signer) external {
        (address who, bool allowed) = abi.decode(_take(keccak256(abi.encode(TAG_SIGNER, signer)), TAG_SIGNER).payload, (address, bool));
        if (who != signer || allowed == isSigner[signer]) revert BadSigner();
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

    function queueSetThreshold(uint8 next) external onlyOwner {
        if (next == 0) revert BadSigner();
        _queue(TAG_THRESHOLD, TAG_THRESHOLD, abi.encode(next));
    }

    function executeSetThreshold() external {
        uint8 next = abi.decode(_take(TAG_THRESHOLD, TAG_THRESHOLD).payload, (uint8));
        if (next == 0 || (enabled && signers.length < next)) revert BadSigner();
        threshold = next;
        emit ThresholdSet(next);
    }

    function queueSetMaxAge(uint32 next) external onlyOwner {
        if (next == 0 || next > MAX_AGE) revert BadSigner();
        _queue(TAG_AGE, TAG_AGE, abi.encode(next));
    }

    function executeSetMaxAge() external {
        uint32 next = abi.decode(_take(TAG_AGE, TAG_AGE).payload, (uint32));
        if (next == 0 || next > MAX_AGE) revert BadSigner();
        maxAge = next;
    }

    function queueSetEnabled(bool next) external onlyOwner {
        _queue(ENABLE_ID, TAG_ENABLE, abi.encode(next));
    }

    function executeSetEnabled() external {
        bool next = abi.decode(_take(ENABLE_ID, TAG_ENABLE).payload, (bool));
        if (next && (threshold == 0 || signers.length < threshold)) revert BadSigner();
        enabled = next;
        emit EnabledSet(next);
    }

    function cancel(bytes32 id) external onlyOwner {
        Pending memory item = _pending[id];
        if (!item.exists) revert Timelocked();
        delete _pending[id];
        emit ActionCancelled(id, item.tag);
    }

    function _queue(bytes32 id, bytes32 tag, bytes memory payload) internal {
        _pending[id] = Pending(uint64(block.timestamp + DELAY), tag, payload, true);
        emit ActionQueued(id, tag, uint64(block.timestamp + DELAY));
    }

    function _take(bytes32 id, bytes32 tag) internal returns (Pending memory pending) {
        pending = _pending[id];
        if (!pending.exists || block.timestamp < pending.readyAt) revert Timelocked();
        if (block.timestamp > uint256(pending.readyAt) + GRACE) revert Timelocked();
        delete _pending[id];
        emit ActionExecuted(id, tag);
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
        (uint256 startPrice, uint32 startStamp, bytes[] memory startSigs, uint256 endPrice, uint32 endStamp, bytes[] memory endSigs) =
            abi.decode(data, (uint256, uint32, bytes[], uint256, uint32, bytes[]));
        if (startPrice == 0 || endPrice == 0) return (PriceStatus.RETRY, 0, 0);
        if (!_fresh(startStamp, lock + window, maxAge_) || !_fresh(endStamp, lock + window * 2, maxAge_)) return (PriceStatus.RETRY, 0, 0);
        if (!_signed(who, threshold_, assetId, startPrice, startStamp, startSigs)) return (PriceStatus.RETRY, 0, 0);
        if (!_signed(who, threshold_, assetId, endPrice, endStamp, endSigs)) return (PriceStatus.RETRY, 0, 0);
        return (PriceStatus.OK, startPrice, endPrice);
    }

    /// @dev The signature is fresh against its own timestamp and the round's price time, not against now.
    function _fresh(uint32 signedAt, uint32 priceTime, uint32 maxAge_) internal pure returns (bool) {
        if (signedAt == 0 || signedAt > priceTime) return false;
        return priceTime - signedAt <= maxAge_;
    }

    function _signed(
        address[] memory who,
        uint8 threshold_,
        bytes32 assetId,
        uint256 price,
        uint32 stamp,
        bytes[] memory signatures
    ) internal view returns (bool) {
        if (signatures.length < threshold_) return false;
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
