// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

struct Point {
    uint256 x;
    uint256 y;
}

library Curve {
    function ecAdd(Point memory a, Point memory b) internal view returns (Point memory r) {
        uint256[4] memory input = [a.x, a.y, b.x, b.y];
        bool ok;
        assembly {
            ok := staticcall(gas(), 0x06, input, 0x80, r, 0x40)
        }
        require(ok, "ecAdd failed");
    }

    function ecMul(Point memory p, uint256 s) internal view returns (Point memory r) {
        uint256[3] memory input = [p.x, p.y, s];
        bool ok;
        assembly {
            ok := staticcall(gas(), 0x07, input, 0x60, r, 0x40)
        }
        require(ok, "ecMul failed");
    }
}

contract Vault {
    Point[8] public G;
    Point public C;
    bool public claimed;

    constructor(Point[8] memory _G, Point memory _C) payable {
        for (uint256 i = 0; i < 8; i++) {
            G[i] = _G[i];
        }
        C = _C;
    }

    function withdraw(uint64[8] calldata v, address payable recipient) external {
        require(!claimed, "already claimed");
        claimed = true;

        Point memory acc = Point(0, 0);
        uint256 total = 0;
        for (uint256 i = 0; i < 8; i++) {
            Point memory term = Curve.ecMul(G[i], uint256(v[i]));
            acc = Curve.ecAdd(acc, term);
            total += uint256(v[i]);
        }

        require(acc.x == C.x && acc.y == C.y, "invalid opening");

        uint256 payout = total > address(this).balance ? address(this).balance : total;
        (bool ok, ) = recipient.call{value: payout}("");
        require(ok, "transfer failed");
    }
}
