// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "./Creditor.sol";
import "./UserVault.sol";
import "./Challenge.sol";

contract Setup {
    Creditor public creditor;
    Challenge public challenge;
    UserVault[8] public users;

    constructor(bytes32[8] memory _saltedLeaves) payable {
        require(msg.value == 800 ether, "need 800 ETH to fund 8 vaults");

        creditor = new Creditor(msg.sender, _saltedLeaves);
        bytes32 root = creditor.ROOT();

        challenge = new Challenge();
        for (uint256 i = 0; i < 8; i++) {
            users[i] = new UserVault{value: 100 ether}(root, i);
        }
    }

    function isSolved() external view returns (bool) {
        return address(challenge).balance >= 50 ether;
    }
}
