// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Point, Curve, Vault} from "./Vault.sol";
import {Challenge} from "./Challenge.sol";

contract Setup {
    Vault public vault;
    Challenge public challenge;

    constructor(uint256[8] memory w, uint64[8] memory v) payable {
        Point memory base = Point(1, 2);
        Point[8] memory G;
        Point memory C = Point(0, 0);

        for (uint256 i = 0; i < 8; i++) {
            G[i] = Curve.ecMul(base, w[i]);
            Point memory term = Curve.ecMul(G[i], uint256(v[i]));
            C = Curve.ecAdd(C, term);
        }

        vault = new Vault{value: msg.value}(G, C);
        challenge = new Challenge(v);
    }

    function isSolved() external view returns (bool) {
        return address(challenge).balance >= 80 ether;
    }
}
