#!/usr/bin/env python3
import ast
import sys

BANNER = r"""
       _ _         _                   _ _
  __ _| | | __ _  | |__   __ _ ___ ___(_) |__   __ _
 / _` | | |/ _` | | '_ \ / _` / __/ __| | '_ \ / _` |
| (_| | | | (_| | | | | | (_| \__ \__ \ | |_) | (_| |
 \__,_|_|_|\__,_| |_| |_|\__,_|___/___/_|_.__/ \__,_|    safe calculator v1.0

 Give me a math expression and I'll compute it.
"""

ALLOWED = (
    ast.Expression,
    ast.Constant,
    ast.UnaryOp, ast.UAdd, ast.USub, ast.Invert,
    ast.BinOp, ast.Add, ast.Sub, ast.Mult, ast.Div,
    ast.FloorDiv, ast.Mod, ast.Pow,
    ast.BitXor, ast.BitAnd, ast.BitOr, ast.LShift, ast.RShift,
    ast.Tuple, ast.List, ast.Load,
    ast.Subscript, ast.Index, ast.Slice,
    ast.Call,
    ast.Attribute,
)


def check(node):
    for n in ast.walk(node):
        if not isinstance(n, ALLOWED):
            raise ValueError(f"forbidden: {type(n).__name__}")


def main():
    print(BANNER)
    try:
        expr = input("calc> ")
    except EOFError:
        return

    try:
        tree = ast.parse(expr, mode="eval")
        check(tree)
    except SyntaxError:
        print("that's not valid math.")
        return
    except ValueError as e:
        print(e)
        return

    env = {"__builtins__": {}}
    try:
        result = eval(compile(tree, "<calc>", "eval"), env, {})
        print("=", result)
    except Exception as e:
        print(f"error: {type(e).__name__}: {e}")


if __name__ == "__main__":
    main()
