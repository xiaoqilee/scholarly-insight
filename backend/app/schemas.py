from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator


class Author(BaseModel):
    name: str | None
    affiliation: str | None = None


class ArticleSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    arxiv_id: str
    latest_version: int
    title: str
    authors: list[Author]
    primary_category: str | None
    published: datetime
    updated: datetime
    abs_url: str
    pdf_url: str | None
    summary: str = Field("", exclude=True)  # full abstract stays on the detail endpoint

    @computed_field
    @property
    def snippet(self) -> str:
        """First ~300 characters of the abstract, cut at a word boundary, for result cards."""
        text = " ".join(self.summary.split())
        return text if len(text) <= 300 else text[:300].rsplit(" ", 1)[0] + "…"

    @field_validator("published", "updated")
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)  # SQLite drops tz


class ArticleDetail(ArticleSummary):
    summary: str = Field(..., exclude=False)
    categories: list[str]
    doi: str | None
    journal_ref: str | None
    comment: str | None


Source = Literal["l1", "db", "stale", "arxiv"]


class Page(BaseModel):
    total_results: int
    page: int
    page_size: int
    total_pages: int
    source: Source
    cached: bool
    stale: bool
    query: str
    results: list[ArticleSummary]


class Detail(BaseModel):
    source: Source
    cached: bool
    stale: bool
    article: ArticleDetail
