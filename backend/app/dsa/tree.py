"""Build a nested comment tree from flat rows (Trees week, LeetCode 1110 / N-ary tree style).

Comments are stored flat with a parent_id. One pass builds a hash map of
id -> node and attaches each node to its parent: O(n). Orphans (parent was
removed) become roots, so nothing is ever lost. Depth is computed with an
iterative DFS so a very deep thread cannot hit Python's recursion limit.
"""
from __future__ import annotations

from typing import Any, Iterable


def build_tree(rows: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """rows: dicts with 'id' and 'parent_id', already in display order (oldest first)."""
    nodes: dict[int, dict[str, Any]] = {}
    order: list[dict[str, Any]] = []
    for r in rows:
        node = {**r, "replies": []}
        nodes[r["id"]] = node
        order.append(node)
    roots: list[dict[str, Any]] = []
    for node in order:
        parent = nodes.get(node["parent_id"]) if node["parent_id"] is not None else None
        (parent["replies"] if parent is not None else roots).append(node)
    stack = [(n, 0) for n in roots]
    while stack:  # iterative DFS to set depth
        node, depth = stack.pop()
        node["depth"] = depth
        stack.extend((child, depth + 1) for child in node["replies"])
    return roots


def count_nodes(roots: list[dict[str, Any]]) -> int:
    """Recursive count (the textbook version); fine for display-sized trees."""
    return sum(1 + count_nodes(n["replies"]) for n in roots)
