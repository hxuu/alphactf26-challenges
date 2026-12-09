// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Challenge {
    uint64[8] public v;

    constructor(uint64[8] memory _v) {
        v = _v;
    }

    function getVector() external view returns (uint64[8] memory) {
        return v;
    }

    receive() external payable {}
}
