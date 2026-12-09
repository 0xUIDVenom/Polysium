// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource} from "./IPriceSource.sol";

/// @notice Fallback price. Disabled until the owner sets signer keys and turns it on.
/// A price is valid only with k distinct owner-set signatures over the asset, the price, and the exact timestamp.
contract SignedPriceSource is IPriceSource {
    uint256 public constant MAX_SIGNERS = 16;
    uint32 public constant MAX_AGE = 30 minutes;

    address public owner;
    bool public enabled;
    uint8 public threshold;
    uint32 public maxAge = 10 minutes;
    mapping(address => bool) public isSigner;
    address[] public signers;

    event SignerSet(address indexed signer, bool allowed);
    event ThresholdSet(uint8 threshold);
    event EnabledSet(bool enabled);
    event OwnerSet(address indexed owner);

    error NotOwner();
    error BadSigner();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert BadSigner();
        owner = next;
        emit OwnerSet(next);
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

    /// @notice Stays off at deployment. Enabling requires a threshold and at least that many signers.
    function setEnabled(bool next) external onlyOwner {
        if (next && (threshold == 0 || signers.length < threshold)) revert BadSigner();
        enabled = next;
        emit EnabledSet(next);
    }

    function signerCount() external view returns (uint256) {
        return signers.length;
    }

    function consult(bytes32 assetId, uint32 endTime, uint32, bytes calldata data) external view returns (bool, uint256) {
        if (!enabled || threshold == 0) return (false, 0);
        try this.readPayload(data) returns (uint256 priceWad, uint32 timestamp, bytes[] memory signatures) {
            if (priceWad == 0 || timestamp != endTime || signatures.length < threshold) return (false, 0);
            if (block.timestamp < timestamp || block.timestamp - timestamp > maxAge) return (false, 0);
            bytes32 digest = keccak256(
                abi.encodePacked(
                    "\x19Ethereum Signed Message:\n32",
                    keccak256(abi.encode(block.chainid, address(this), assetId, priceWad, timestamp))
                )
            );
            uint256 valid;
            address[] memory seen = new address[](signatures.length);
            for (uint256 i; i < signatures.length && valid < threshold; i++) {
                address signer = _recover(digest, signatures[i]);
                if (!isSigner[signer]) continue;
                bool duplicate;
                for (uint256 j; j < valid; j++) {
                    if (seen[j] == signer) duplicate = true;
                }
                if (duplicate) continue;
                seen[valid] = signer;
                valid++;
            }
            if (valid < threshold) return (false, 0);
            return (true, priceWad);
        } catch {
            return (false, 0);
        }
    }

    function readPayload(bytes calldata data) external pure returns (uint256 priceWad, uint32 timestamp, bytes[] memory signatures) {
        return abi.decode(data, (uint256, uint32, bytes[]));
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
