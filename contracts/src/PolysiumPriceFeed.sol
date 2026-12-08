// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title PolysiumPriceFeed
/// @notice M-of-N EIP-712 prices for HIP-4 markets. A trade carries the signed
///         mid. Quotes older than 45s, more than 5s in the future, or older than
///         the last accepted quote are rejected. Prices are clamped to
///         [0.005, 0.995]. Signer-set changes wait 48 hours. Ownership transfer
///         waits 48 hours. An emergency freeze expires on its own.
contract PolysiumPriceFeed {
    uint256 public constant MAX_AGE = 45;
    uint256 public constant MAX_SKEW = 5;
    uint16 public constant MIN_PX = 50;
    uint16 public constant MAX_PX = 9950;
    uint64 public constant TIMELOCK = 48 hours;
    uint64 public constant MAX_FREEZE = 6 hours;
    uint256 public constant MAX_SIGNERS = 5;

    bytes32 public constant QUOTE_TYPEHASH = keccak256(
        "Quote(uint256 chainId,address vault,uint256 marketId,uint8 outcomeIndex,uint16 priceBps,uint64 expiry,address taker,uint256 nonce,uint64 epoch)"
    );
    bytes32 public constant RESULT_TYPEHASH =
        keccak256("Result(uint256 marketId,uint8 winner,uint64 observedAt,uint256 nonce,uint64 epoch)");

    bytes32 public immutable DOMAIN;

    address public owner;
    address public pendingOwner;
    uint64 public ownerEta;

    uint64 public epoch = 1;
    uint8 public threshold;
    uint8 public signerCount;
    mapping(address => bool) public isSigner;

    uint64 public frozenUntil;

    mapping(uint256 => uint64) public lastObservedAt;
    /// @notice Next quote nonce. Signers must use this value. Callers cannot pick another.
    uint256 public quoteNonce;
    /// @notice Per signer, the next nonce that signer may still sign. Stops a signer reusing one.
    mapping(address => uint256) public signerCursor;
    mapping(uint256 => mapping(address => Acceptance)) public quotes;

    struct Acceptance {
        address vault;
        uint16 px;
        uint64 expiry;
        uint8 outcome;
    }
    mapping(uint256 => uint64) public lastResultAt;
    mapping(uint256 => uint256) public lastResultNonce;

    struct PendingSigners {
        address a;
        address b;
        address c;
        address d;
        address e;
        uint8 count;
        uint8 nextThreshold;
        uint64 eta;
    }

    PendingSigners public pendingSigners;

    event QuoteAccepted(uint256 indexed marketId, uint16 priceBps, uint64 observedAt, uint256 nonce, uint64 epoch);
    event ResultAccepted(uint256 indexed marketId, uint8 winner, uint64 observedAt, uint256 nonce, uint64 epoch);
    event SignersQueued(uint8 count, uint8 threshold, uint64 eta);
    event SignersApplied(uint64 epoch, uint8 count, uint8 threshold);
    event OwnerQueued(address indexed next, uint64 eta);
    event OwnerAccepted(address indexed owner);
    event Frozen(uint64 until);

    error NotOwner();
    error BadTime();
    error Stale();
    error Future();
    error Older();
    error Nonce();
    error FrozenFeed();
    error BadSig();
    error Threshold();
    error Early();
    error ZeroAddress();
    error Length();
    error Taker();
    error Deadline();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address owner_, address[] memory signers_, uint8 threshold_) {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
        _setSigners(signers_, threshold_);
        DOMAIN = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("PolysiumPriceFeed"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
    }

    function tradingOpen() external view returns (bool) {
        return block.timestamp >= frozenUntil;
    }

    /// @notice Freeze trading. The freeze ends by itself, at latest 6 hours out.
    function freeze(uint64 seconds_) external onlyOwner {
        if (seconds_ == 0 || seconds_ > MAX_FREEZE) revert BadTime();
        uint64 until = uint64(block.timestamp) + seconds_;
        if (until > frozenUntil) frozenUntil = until;
        emit Frozen(until);
    }

    function queueOwner(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        pendingOwner = next;
        ownerEta = uint64(block.timestamp) + TIMELOCK;
        emit OwnerQueued(next, ownerEta);
    }

    function acceptOwner() external {
        if (msg.sender != pendingOwner || block.timestamp < ownerEta) revert Early();
        owner = msg.sender;
        pendingOwner = address(0);
        ownerEta = 0;
        emit OwnerAccepted(msg.sender);
    }

    function queueSigners(address[] calldata signers_, uint8 threshold_) external onlyOwner {
        if (signers_.length == 0 || signers_.length > MAX_SIGNERS || threshold_ == 0 || threshold_ > signers_.length) {
            revert Threshold();
        }
        address prev;
        for (uint256 i; i < signers_.length; i++) {
            if (signers_[i] == address(0) || signers_[i] <= prev) revert BadSig();
            prev = signers_[i];
        }
        PendingSigners memory p;
        p.count = uint8(signers_.length);
        p.nextThreshold = threshold_;
        p.eta = uint64(block.timestamp) + TIMELOCK;
        if (signers_.length > 0) p.a = signers_[0];
        if (signers_.length > 1) p.b = signers_[1];
        if (signers_.length > 2) p.c = signers_[2];
        if (signers_.length > 3) p.d = signers_[3];
        if (signers_.length > 4) p.e = signers_[4];
        pendingSigners = p;
        emit SignersQueued(p.count, threshold_, p.eta);
    }

    function applySigners() external {
        PendingSigners memory p = pendingSigners;
        if (p.eta == 0 || block.timestamp < p.eta) revert Early();
        address[] memory signers_ = new address[](p.count);
        if (p.count > 0) signers_[0] = p.a;
        if (p.count > 1) signers_[1] = p.b;
        if (p.count > 2) signers_[2] = p.c;
        if (p.count > 3) signers_[3] = p.d;
        if (p.count > 4) signers_[4] = p.e;
        _clearSigners();
        _setSigners(signers_, p.nextThreshold);
        epoch += 1;
        delete pendingSigners;
        emit SignersApplied(epoch, p.count, p.nextThreshold);
    }

    /// @notice The taker is msg.sender. The nonce is the contract's quoteNonce, not an argument.
    ///         chainId, vault, market, outcome and expiry are part of the signed quote and checked here.
    function acceptQuote(
        address vault_,
        uint256 marketId,
        uint8 outcomeIndex,
        uint16 priceBps,
        uint64 expiry,
        bytes[] calldata sigs
    ) external returns (uint16 px) {
        if (block.timestamp < frozenUntil) revert FrozenFeed();
        if (msg.sender == address(0) || vault_ == address(0) || outcomeIndex > 1) revert Length();
        if (expiry < block.timestamp || expiry > block.timestamp + MAX_AGE) revert Deadline();
        if (expiry < lastObservedAt[marketId]) revert Older();
        uint256 nonce = quoteNonce;
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                DOMAIN,
                keccak256(
                    abi.encode(
                        QUOTE_TYPEHASH,
                        block.chainid,
                        vault_,
                        marketId,
                        outcomeIndex,
                        priceBps,
                        expiry,
                        msg.sender,
                        nonce,
                        epoch
                    )
                )
            )
        );
        _verify(digest, sigs);
        _consumeNonce(digest, sigs, nonce);
        quoteNonce = nonce + 1;
        px = priceBps < MIN_PX ? MIN_PX : priceBps > MAX_PX ? MAX_PX : priceBps;
        quotes[marketId][msg.sender] = Acceptance({vault: vault_, px: px, expiry: expiry, outcome: outcomeIndex});
        lastObservedAt[marketId] = expiry;
        emit QuoteAccepted(marketId, px, expiry, nonce, epoch);
    }

    /// @notice Only the vault named in the quote can take it, and only for that taker and outcome.
    function consume(uint256 marketId, uint8 outcomeIndex, address taker) external returns (uint16 px) {
        Acceptance memory quote = quotes[marketId][taker];
        if (quote.vault != msg.sender || quote.outcome != outcomeIndex || quote.expiry < block.timestamp) revert Taker();
        delete quotes[marketId][taker];
        return quote.px;
    }

    function acceptResult(uint256 marketId, uint8 winner, uint64 observedAt, uint256 nonce, bytes[] calldata sigs)
        external
        returns (uint8)
    {
        if (winner > 1) revert Length();
        _fresh(observedAt);
        if (observedAt < lastResultAt[marketId]) revert Older();
        if (nonce <= lastResultNonce[marketId]) revert Nonce();
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                DOMAIN,
                keccak256(abi.encode(RESULT_TYPEHASH, marketId, winner, observedAt, nonce, epoch))
            )
        );
        _verify(digest, sigs);
        lastResultAt[marketId] = observedAt;
        lastResultNonce[marketId] = nonce;
        emit ResultAccepted(marketId, winner, observedAt, nonce, epoch);
        return winner;
    }

    function _fresh(uint64 observedAt) internal view {
        if (observedAt + MAX_AGE < block.timestamp) revert Stale();
        if (observedAt > block.timestamp + MAX_SKEW) revert Future();
    }

    function _verify(bytes32 digest, bytes[] calldata sigs) internal view {
        if (sigs.length < threshold) revert Threshold();
        address prev;
        uint256 ok;
        for (uint256 i; i < sigs.length; i++) {
            address signer = _recover(digest, sigs[i]);
            if (signer <= prev || !isSigner[signer]) revert BadSig();
            prev = signer;
            ok += 1;
        }
        if (ok < threshold) revert Threshold();
    }

    function _consumeNonce(bytes32 digest, bytes[] calldata sigs, uint256 nonce) internal {
        address prev;
        for (uint256 i; i < sigs.length; i++) {
            address signer = _recover(digest, sigs[i]);
            if (signer <= prev) revert BadSig();
            if (signerCursor[signer] > nonce) revert Nonce();
            signerCursor[signer] = nonce + 1;
            prev = signer;
        }
    }

    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) revert BadSig();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) revert BadSig();
        if (v < 27) v += 27;
        if (v != 27 && v != 28) revert BadSig();
        address signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert BadSig();
        return signer;
    }

    function _clearSigners() internal {
        // Signers are few. The apply path passes the new set; old flags are cleared
        // by walking storage only for the addresses we still know. The constructor
        // path does not call this. applySigners rebuilds from the pending struct
        // after clearing the previous set, which is kept in `known`.
        for (uint256 i; i < known.length; i++) {
            isSigner[known[i]] = false;
        }
        delete known;
        signerCount = 0;
    }

    address[] internal known;

    function _setSigners(address[] memory signers_, uint8 threshold_) internal {
        if (signers_.length == 0 || signers_.length > MAX_SIGNERS || threshold_ == 0 || threshold_ > signers_.length) {
            revert Threshold();
        }
        address prev;
        for (uint256 i; i < signers_.length; i++) {
            address s = signers_[i];
            if (s == address(0) || s <= prev || isSigner[s]) revert BadSig();
            isSigner[s] = true;
            known.push(s);
            prev = s;
        }
        signerCount = uint8(signers_.length);
        threshold = threshold_;
    }
}
