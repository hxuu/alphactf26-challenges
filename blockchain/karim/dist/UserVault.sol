// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

contract UserVault {
    bytes32 public immutable ROOT;
    uint256 public immutable USER_INDEX;
    bool public settled;

    constructor(bytes32 _root, uint256 _userIndex) payable {
        ROOT = _root;
        USER_INDEX = _userIndex;
    }

    function settle(
        uint256 amount,
        bytes32 salt,
        bytes32[] calldata siblings,
        address payable recipient
    ) external {
        require(!settled, "already settled");

        bytes32 current = keccak256(abi.encodePacked(amount, salt));

        uint256 idx = USER_INDEX;
        for (uint256 i = 0; i < siblings.length; i++) {
            if (idx % 2 == 0) {
                current = keccak256(abi.encodePacked(current, siblings[i]));
            } else {
                current = keccak256(abi.encodePacked(siblings[i], current));
            }
            idx >>= 1;
        }

        require(current == ROOT, "invalid proof");
        settled = true;

        uint256 payout = amount > address(this).balance
            ? address(this).balance
            : amount;

        (bool ok, ) = recipient.call{value: payout}("");
        require(ok, "transfer failed");
    }
}
