#!/usr/bin/env python3
import ast

class Neuter(ast.NodeTransformer):
    """Every call and import becomes a no-op."""

    def visit(self, node):
        if isinstance(node, ast.Call):
            return self.zap_call(node)
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            return self.zap_import(node)
        return self.generic_visit(node)

    def zap_call(self, node):
        self.generic_visit(node)
        return ast.copy_location(
            ast.Call(func=ast.Name(id="stub_call", ctx=ast.Load()), args=[], keywords=[]),
            node,
        )

    def zap_import(self, node):                # import x [as y] / from x import y
        self.generic_visit(node)
        return ast.copy_location(
            ast.Expr(value=ast.Call(func=ast.Name(id="stub_import", ctx=ast.Load()), args=[], keywords=[])),
            node,
        )


ns = {}
exec("def stub_call(*args, **kwargs):\n    print('nope.')", ns)
stub_call = ns["stub_call"]


def stub_import(*args, **kwargs):
    print("no import.")


def main():
    print("Send me Python. End your code with a line containing only EOF.")
    lines = []
    while True:
        try:
            line = input(">>> " if not lines else "... ")
        except EOFError:
            break
        if line == "EOF":
            break
        lines.append(line)
    src = "\n".join(lines)
    try:
        tree = ast.parse(src, mode="exec")
    except SyntaxError as e:
        print(f"syntax error: {e}")
        return

    Neuter().visit(tree)
    ast.fix_missing_locations(tree)

    env = {"__builtins__": {}, "stub_call": stub_call, "stub_import": stub_import}
    try:
        exec(compile(tree, "<payload>", "exec"), env)
    except Exception as e:
        print(f"error: {type(e).__name__}: {e}")


if __name__ == "__main__":
    main()
