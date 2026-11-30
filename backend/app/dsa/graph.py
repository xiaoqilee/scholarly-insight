"""Co-author graph and BFS for "related papers" (Trees & Graphs week, LeetCode 133 / 752 style).

The graph is bipartite: paper <-> author. Two papers are 1 hop apart if they
share an author, 2 hops apart if an author of one has co-authored with an
author of the other. BFS from a paper visits papers in order of hop distance,
which is exactly the "closeness" we want to rank by.

    add_paper: O(a)          (a = authors on the paper)
    related:   O(V + E) worst case, bounded in practice by max_visit

Built in memory from every article we cache, so it costs no arXiv calls.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

from .trie import normalize


@dataclass
class Related:
    arxiv_id: str
    hops: int  # 1 = shares an author, 2 = written by a co-author of an author
    linked_by: list[str] = field(default_factory=list)  # authors through whom we reached it


class CoauthorGraph:
    def __init__(self):
        self.paper_authors: dict[str, list[str]] = {}  # paper -> author keys
        self.author_papers: dict[str, set[str]] = {}  # author key -> papers
        self.display: dict[str, str] = {}  # author key -> display name

    def __len__(self) -> int:
        return len(self.paper_authors)

    def add_paper(self, arxiv_id: str, authors: list[str]) -> None:
        keys = list(dict.fromkeys(normalize(n) for n in authors if n and n.strip()))
        for name in authors:
            if name and name.strip():
                self.display.setdefault(normalize(name), name)
        for key in set(self.paper_authors.get(arxiv_id, [])) - set(keys):
            self.author_papers.get(key, set()).discard(arxiv_id)  # author list changed
        for key in keys:
            self.author_papers.setdefault(key, set()).add(arxiv_id)
        self.paper_authors[arxiv_id] = keys

    def related(self, arxiv_id: str, max_hops: int = 2, max_visit: int = 5000) -> list[Related]:
        """Level-order BFS: authors at level h lead to papers at distance h.

        Ordered by hops, then by how many authors link it (more = closer).
        """
        if arxiv_id not in self.paper_authors:
            return []
        found: dict[str, Related] = {}
        frontier = deque(self.paper_authors[arxiv_id])
        seen_authors = set(frontier)
        for hops in range(1, max_hops + 1):
            next_level: deque[str] = deque()
            while frontier and len(found) < max_visit:
                author = frontier.popleft()
                for paper in sorted(self.author_papers.get(author, ())):
                    if paper == arxiv_id:
                        continue
                    rel = found.get(paper)
                    if rel is None:
                        rel = found[paper] = Related(paper, hops)
                    name = self.display[author]
                    if rel.hops == hops and name not in rel.linked_by:
                        rel.linked_by.append(name)
                    if hops < max_hops:
                        for co in self.paper_authors.get(paper, ()):
                            if co not in seen_authors:
                                seen_authors.add(co)
                                next_level.append(co)
            frontier = next_level
        return sorted(found.values(), key=lambda r: (r.hops, -len(r.linked_by), r.arxiv_id))
