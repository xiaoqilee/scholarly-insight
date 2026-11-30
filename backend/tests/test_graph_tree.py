"""Co-author BFS and the comment tree."""
import random

from app.dsa.graph import CoauthorGraph
from app.dsa.tree import build_tree, count_nodes


def _brute_force_hops(papers: dict[str, list[str]], start: str) -> dict[str, int]:
    """Oracle: hop distance by repeated set expansion (no BFS queue)."""
    dist: dict[str, int] = {}
    reached_authors = set(papers[start])
    for hops in (1, 2):
        level = {p for p, a in papers.items() if p != start and p not in dist and set(a) & reached_authors}
        for p in level:
            dist[p] = hops
        reached_authors |= {a for p in level for a in papers[p]}
    return dist


def test_bfs_matches_oracle_on_random_graphs():
    rnd = random.Random(7)
    for _ in range(200):
        authors = [f"A{i}" for i in range(rnd.randint(2, 15))]
        papers = {f"P{i}": rnd.sample(authors, rnd.randint(1, min(3, len(authors)))) for i in range(rnd.randint(1, 25))}
        g = CoauthorGraph()
        for p, a in papers.items():
            g.add_paper(p, a)
        start = rnd.choice(list(papers))
        got = {r.arxiv_id: r.hops for r in g.related(start)}
        assert got == _brute_force_hops(papers, start)


def test_graph_ranks_by_hops_then_shared_and_handles_updates():
    g = CoauthorGraph()
    g.add_paper("P", ["Ann", "Bob"])
    g.add_paper("Q", ["Bob", "Cid"])
    g.add_paper("S", ["ann", "Bob"])  # case-insensitive author match
    g.add_paper("R", ["Cid", "Dee"])
    rel = g.related("P")
    assert [(r.arxiv_id, r.hops) for r in rel] == [("S", 1), ("Q", 1), ("R", 2)]
    assert rel[0].linked_by == ["Ann", "Bob"] and rel[2].linked_by == ["Cid"]
    g.add_paper("S", ["Zed"])  # new version dropped the shared authors
    assert [r.arxiv_id for r in g.related("P")] == ["Q", "R"]
    assert g.related("missing") == []


def test_comment_tree():
    rows = [{"id": 1, "parent_id": None}, {"id": 2, "parent_id": 1}, {"id": 3, "parent_id": 1},
            {"id": 4, "parent_id": 3}, {"id": 5, "parent_id": 42}]
    tree = build_tree(rows)
    assert [n["id"] for n in tree] == [1, 5]  # orphan kept as a root
    assert [c["id"] for c in tree[0]["replies"]] == [2, 3]
    assert tree[0]["replies"][1]["replies"][0]["depth"] == 2
    assert count_nodes(tree) == 5
    deep = [{"id": i, "parent_id": i - 1 if i else None} for i in range(5000)]
    assert build_tree(deep)[0]["depth"] == 0  # iterative: no recursion limit
