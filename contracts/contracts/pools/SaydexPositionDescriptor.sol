// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity =0.7.6;
pragma abicoder v2;

import '@openzeppelin/contracts/utils/Strings.sol';
import '@uniswap/lib/contracts/libraries/SafeERC20Namer.sol';
import '@uniswap/v3-periphery/contracts/interfaces/INonfungiblePositionManager.sol';
import '@uniswap/v3-periphery/contracts/interfaces/INonfungibleTokenPositionDescriptor.sol';
import 'base64-sol/base64.sol';

/// @title Saydex position card
/// @notice Draws the picture and text that wallets show for a Saydex position. It holds no funds.
contract SaydexPositionDescriptor is INonfungibleTokenPositionDescriptor {
    using Strings for uint256;

    /// @inheritdoc INonfungibleTokenPositionDescriptor
    function tokenURI(INonfungiblePositionManager positionManager, uint256 tokenId)
        external
        view
        override
        returns (string memory)
    {
        (string memory pair, string memory feeText, string memory range) = _describe(positionManager, tokenId);
        string memory image = Base64.encode(bytes(_svg(pair, feeText, range, tokenId.toString())));

        bytes memory json =
            abi.encodePacked(
                '{"name":"Saydex ',
                pair,
                ' ',
                feeText,
                ' #',
                tokenId.toString(),
                '","description":"A liquidity position in a Saydex pool. Whoever holds this NFT controls the money in it. ',
                'Anyone can create a token with any symbol, so check the token addresses before you buy it.",',
                '"image":"data:image/svg+xml;base64,',
                image,
                '"}'
            );
        return string(abi.encodePacked('data:application/json;base64,', Base64.encode(json)));
    }

    function _describe(INonfungiblePositionManager positionManager, uint256 tokenId)
        private
        view
        returns (
            string memory pair,
            string memory feeText,
            string memory range
        )
    {
        (, , address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, , , , , ) =
            positionManager.positions(tokenId);
        pair = string(
            abi.encodePacked(
                _clean(SafeERC20Namer.tokenSymbol(token0)),
                '/',
                _clean(SafeERC20Namer.tokenSymbol(token1))
            )
        );
        feeText = _percent(fee);
        range = string(abi.encodePacked(_signed(tickLower), ' to ', _signed(tickUpper)));
    }

    function _svg(
        string memory pair,
        string memory feeText,
        string memory range,
        string memory id
    ) private pure returns (string memory) {
        return
            string(
                abi.encodePacked(
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 440" font-family="Inter,Arial,sans-serif" fill="#fff">',
                    '<rect width="320" height="440" rx="24" fill="#0b0d10"/>',
                    '<g transform="translate(24 24) scale(.16)"><path d="M170 0L28 112l142 40z" fill="#18d8d1"/>',
                    '<path d="M170 0v152l168-40z" fill="#21d7df"/><path d="M28 112l142 40v278L28 295z" fill="#0877e8"/>',
                    '<path d="M338 112l-168 40v278l140-135z" fill="#6e2deb"/></g>',
                    '<text x="92" y="66" font-size="24" font-weight="700">Saydex</text>',
                    '<text x="24" y="220" font-size="28" font-weight="700">',
                    pair,
                    abi.encodePacked(
                        '</text><text x="24" y="256" font-size="18" fill="#18d8d1">',
                        feeText,
                        ' fee</text><text x="24" y="372" font-size="14" fill="#9aa3ad">Ticks ',
                        range,
                        '</text><text x="24" y="400" font-size="14" fill="#9aa3ad">Position #',
                        id,
                        '</text></svg>'
                    )
                )
            );
    }

    /// @dev A token chooses its own symbol. Only plain characters get through, so it cannot add code to the card.
    function _clean(string memory symbol) private pure returns (string memory) {
        bytes memory from = bytes(symbol);
        bytes memory kept = new bytes(10);
        uint256 n;
        for (uint256 i = 0; i < from.length && n < 10; i++) {
            uint8 c = uint8(from[i]);
            bool plain = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c == 45 || c == 46;
            if (plain) kept[n++] = from[i];
        }
        if (n == 0) return 'TOKEN';
        assembly {
            mstore(kept, n)
        }
        return string(kept);
    }

    /// @dev Fees are in hundredths of a basis point: 500 is 0.05%.
    function _percent(uint24 fee) private pure returns (string memory) {
        uint256 whole = fee / 10000;
        uint256 part = fee % 10000;
        if (part == 0) return string(abi.encodePacked(whole.toString(), '%'));
        bytes memory digits = new bytes(4);
        uint256 length = 4;
        for (uint256 i = 4; i > 0; i--) {
            digits[i - 1] = bytes1(uint8(48 + (part % 10)));
            part /= 10;
        }
        while (digits[length - 1] == '0') length--;
        assembly {
            mstore(digits, length)
        }
        return string(abi.encodePacked(whole.toString(), '.', digits, '%'));
    }

    function _signed(int24 tick) private pure returns (string memory) {
        return tick < 0 ? string(abi.encodePacked('-', uint256(-int256(tick)).toString())) : uint256(tick).toString();
    }
}
