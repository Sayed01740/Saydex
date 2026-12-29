// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title SaydexRouter
/// @notice Passes a swap or bridge transaction from a Saydex user on to Relay in one step.
/// @dev No owner, no fee, no upgrade. It holds nothing between transactions:
///      - only the caller's own tokens are pulled, for the exact amount of the trade;
///      - only the three Relay contracts set at deployment can be called;
///      - Relay's allowance is cleared and whatever was not used goes back to the caller.
///      When Relay moves to new contracts, deploy a new router. This one then simply stops being used.
contract SaydexRouter {
    /// @param token Zero address for the network coin.
    event Trade(address indexed user, address indexed token, uint256 amount, address indexed target);

    error TargetNotAllowed();
    error NothingToTrade();
    error UnexpectedCoin();
    error WrongAmountReceived();
    error TokenCallFailed();
    error CoinRefundFailed();
    error Reentered();
    error NotAContract();

    address public immutable relayRouter;
    address public immutable relayApprovalProxy;
    address public immutable relayDepository;

    uint256 private lock = 1;

    modifier nonReentrant() {
        if (lock != 1) revert Reentered();
        lock = 2;
        _;
        lock = 1;
    }

    constructor(address router, address approvalProxy, address depository) {
        if (router.code.length == 0 || approvalProxy.code.length == 0 || depository.code.length == 0) revert NotAContract();
        relayRouter = router;
        relayApprovalProxy = approvalProxy;
        relayDepository = depository;
    }

    /// @notice Trades the network coin sent with the call.
    function tradeNative(address target, bytes calldata data) external payable nonReentrant {
        if (msg.value == 0) revert NothingToTrade();
        uint256 coinBefore = address(this).balance - msg.value;

        emit Trade(msg.sender, address(0), msg.value, target);
        _callRelay(target, msg.value, data);
        _returnCoin(coinBefore);
    }

    /// @notice Trades `amount` of `token`. The caller must have approved this contract for that amount.
    function tradeToken(address token, uint256 amount, address target, bytes calldata data) external nonReentrant {
        if (amount == 0) revert NothingToTrade();
        if (token.code.length == 0) revert NotAContract();
        uint256 coinBefore = address(this).balance;
        uint256 tokenBefore = _balance(token);

        _tokenCall(token, abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), amount)); // transferFrom
        // Tokens that take a cut on transfer cannot be traded for the quoted amount.
        if (_balance(token) != tokenBefore + amount) revert WrongAmountReceived();

        emit Trade(msg.sender, token, amount, target);
        _approve(token, target, amount);
        _callRelay(target, 0, data);
        _approve(token, target, 0);

        uint256 tokenAfter = _balance(token);
        if (tokenAfter > tokenBefore) {
            _tokenCall(token, abi.encodeWithSelector(0xa9059cbb, msg.sender, tokenAfter - tokenBefore)); // transfer
        }
        _returnCoin(coinBefore);
    }

    /// @dev Relay may hand back coin it did not use. Nobody else can pay this contract by mistake.
    receive() external payable {
        if (!_isRelay(msg.sender)) revert UnexpectedCoin();
    }

    function _isRelay(address a) private view returns (bool) {
        return a == relayRouter || a == relayApprovalProxy || a == relayDepository;
    }

    function _callRelay(address target, uint256 value, bytes calldata data) private {
        if (!_isRelay(target)) revert TargetNotAllowed();
        (bool ok, bytes memory result) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
    }

    function _returnCoin(uint256 coinBefore) private {
        uint256 coinAfter = address(this).balance;
        if (coinAfter > coinBefore) {
            (bool ok, ) = msg.sender.call{value: coinAfter - coinBefore}("");
            if (!ok) revert CoinRefundFailed();
        }
    }

    function _approve(address token, address spender, uint256 amount) private {
        if (!_isRelay(spender)) revert TargetNotAllowed();
        _tokenCall(token, abi.encodeWithSelector(0x095ea7b3, spender, amount)); // approve
    }

    function _balance(address token) private view returns (uint256) {
        (bool ok, bytes memory result) = token.staticcall(abi.encodeWithSelector(0x70a08231, address(this))); // balanceOf
        if (!ok || result.length < 32) revert TokenCallFailed();
        return abi.decode(result, (uint256));
    }

    /// @dev Some tokens return nothing instead of true.
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory result) = token.call(data);
        if (!ok || (result.length != 0 && (result.length < 32 || !abi.decode(result, (bool))))) revert TokenCallFailed();
    }
}
