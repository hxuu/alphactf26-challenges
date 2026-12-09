// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "./UserVault.sol";

contract Creditor {
    address public immutable OWNER;

    // Salted Merkle tree hashes stored on-chain (M_i and r_i stay private off-chain)
    bytes32[8] public leaves;
    bytes32[4] public level1;
    bytes32[2] public level2;
    bytes32 public immutable ROOT;

    constructor(address _owner, bytes32[8] memory _leaves) {
        OWNER = _owner;
        leaves = _leaves;

        // Build internal nodes on-chain from the 8 salted leaf hashes
        for (uint256 i = 0; i < 4; i++) {
            level1[i] = keccak256(abi.encodePacked(leaves[2 * i], leaves[2 * i + 1]));
        }
        for (uint256 i = 0; i < 2; i++) {
            level2[i] = keccak256(abi.encodePacked(level1[2 * i], level1[2 * i + 1]));
        }
        ROOT = keccak256(abi.encodePacked(level2[0], level2[1]));
    }

    // Honest owner collects debt from a user vault by revealing (amount, salt) off-chain
    function collectDebt(
        UserVault vault,
        uint256 amount,
        bytes32 salt,
        bytes32[] calldata siblings
    ) external {
        require(msg.sender == OWNER, "only owner");
        vault.settle(amount, salt, siblings, payable(address(this)));
    }

    receive() external payable {}
}
