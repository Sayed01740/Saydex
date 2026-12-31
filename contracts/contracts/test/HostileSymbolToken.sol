// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test only: a token whose symbol tries to break out of the position card.
contract HostileSymbolToken is ERC20 {
    constructor() ERC20("Hostile", '"}<script>x') {
        _mint(msg.sender, 1e24);
    }
}
