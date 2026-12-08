"""Request bodies, validated with Pydantic before anything touches the database."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

OrderStatus = Literal["new", "cooking", "ready", "served", "cancelled"]

# Which status can follow which. Anything else is rejected with 409.
# One step back is allowed for a cook's mis-click (or a pizza sent back to the oven);
# a served or cancelled order is final.
TRANSITIONS: dict[str, set[str]] = {
    "new": {"cooking", "cancelled"},
    "cooking": {"ready", "new", "cancelled"},
    "ready": {"served", "cooking"},
    "served": set(),
    "cancelled": set(),
}


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=200)


class OrderLineIn(BaseModel):
    item_id: int
    qty: int = Field(ge=1, le=20)
    extras: list[int] = Field(default_factory=list, max_length=6)

    @field_validator("extras")
    @classmethod
    def unique_sorted(cls, v: list[int]) -> list[int]:
        # "buffalo + nduja" and "nduja + buffalo" are the same pizza
        return sorted(set(v))


class OrderIn(BaseModel):
    kind: Literal["table", "takeaway"] = "table"
    table_no: int | None = Field(default=None, ge=1, le=99)
    customer_name: str | None = Field(default=None, max_length=40)
    items: list[OrderLineIn] = Field(min_length=1, max_length=30)
    note: str = Field(default="", max_length=200)

    @field_validator("note")
    @classmethod
    def strip_note(cls, v: str) -> str:
        return v.strip()

    @field_validator("customer_name")
    @classmethod
    def strip_name(cls, v: str | None) -> str | None:
        return v.strip() or None if v is not None else None

    @model_validator(mode="after")
    def where_it_goes(self):
        if self.kind == "table" and self.table_no is None:
            raise ValueError("table_no is required for a table order")
        if self.kind == "takeaway" and not self.customer_name:
            raise ValueError("customer_name is required for takeaway")
        if self.kind == "takeaway":
            self.table_no = None
        else:
            self.customer_name = None
        return self


class StatusIn(BaseModel):
    status: OrderStatus


Station = Literal["forno", "cucina", "bar"]
Tag = Literal["veg", "spicy"]


class MenuItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=200)
    category: str = Field(min_length=1, max_length=30)
    price_cents: int = Field(gt=0, le=100_000)
    available: bool = True
    station: Station = "cucina"
    tags: list[Tag] = Field(default_factory=list)


class MenuItemPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    description: str | None = Field(default=None, max_length=200)
    category: str | None = Field(default=None, min_length=1, max_length=30)
    price_cents: int | None = Field(default=None, gt=0, le=100_000)
    available: bool | None = None
    station: Station | None = None
    tags: list[Tag] | None = None


class ExtraPatch(BaseModel):
    available: bool | None = None
    price_cents: int | None = Field(default=None, ge=0, le=10_000)
