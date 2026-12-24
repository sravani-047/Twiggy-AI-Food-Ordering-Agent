"""
Twiggy Commerce API — Python FastAPI Service
Deployable to Google Cloud Run alongside PostgreSQL or SQLite.
Mirrors the live Node/Express Commerce API mounted at /api/v1.
"""
from __future__ import annotations

import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, List, Optional
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

DB_PATH = Path(os.getenv("TWIGGY_DB_PATH", "data/twiggy.sqlite"))
FREE_DELIVERY_THRESHOLD = 499.0
DELIVERY_FEE = 40.0
GST_RATE = 0.05

app = FastAPI(
    title="Twiggy Commerce API",
    version="1.0.0",
    description="REST API for restaurants, menus, allergen checks, carts, and orders.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def is_open_now(open_time: Optional[str], close_time: Optional[str], flag: Optional[int]) -> bool:
    if flag == 1:
        return True
    if flag == 0:
        return False
    if not open_time or not close_time:
        return True
    try:
        sh, sm = map(int, open_time.split(":")[:2])
        eh, em = map(int, close_time.split(":")[:2])
        now = datetime.now(ZoneInfo("Asia/Kolkata"))
        cur = now.hour * 60 + now.minute
        start, end = sh * 60 + sm, eh * 60 + em
        return start <= cur <= end if start <= end else (cur >= start or cur <= end)
    except Exception:
        return True


def serialize_dish(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "restaurantId": row["restaurant_id"],
        "restaurantName": row["restaurant_name"] if "restaurant_name" in row.keys() else None,
        "restaurantCity": row["restaurant_city"] if "restaurant_city" in row.keys() else None,
        "name": row["name"],
        "category": row["category"],
        "description": row["description"],
        "price": float(row["price"]),
        "isVeg": bool(row["is_veg"]),
        "isJain": bool(row["is_jain"]),
        "spiceLevel": row["spice_level"],
        "ingredients": json.loads(row["ingredients_json"] or "[]"),
        "allergens": json.loads(row["allergens_json"] or "[]"),
        "isAvailable": bool(row["is_available"]),
        "calories": row["calories"],
        "prepTimeMins": row["prep_time_mins"],
        "rating": row["rating"],
    }


def serialize_restaurant(row: sqlite3.Row) -> dict[str, Any]:
    open_now = is_open_now(row["open_time"], row["close_time"], row["is_open_flag"])
    return {
        "id": row["id"],
        "name": row["name"],
        "city": row["city"],
        "locality": row["locality"],
        "cuisine": json.loads(row["cuisine_json"] or "[]"),
        "rating": row["rating"],
        "priceForTwo": row["price_for_two"],
        "deliveryTimeMins": row["delivery_time_mins"],
        "openTime": row["open_time"],
        "closeTime": row["close_time"],
        "isPureVeg": bool(row["is_pure_veg"]),
        "hasJainOptions": bool(row["has_jain_options"]),
        "address": row["address"],
        "description": row["description"],
        "isOpenNow": open_now,
        "dishCount": row["dish_count"] if "dish_count" in row.keys() else 0,
    }


class CartItemCreate(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=20)
    special_instructions: Optional[str] = None
    replace_if_different_restaurant: bool = False


class CartItemUpdate(BaseModel):
    quantity: int = Field(..., ge=0, le=20)


class OrderCreate(BaseModel):
    user_id: str = "guest"
    delivery_address: str
    payment_method: str = "UPI"
    notes: Optional[str] = None


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "twiggy-fastapi-commerce"}


@app.get("/api/v1/restaurants")
def list_restaurants(
    q: Optional[str] = None,
    city: Optional[str] = None,
    cuisine: Optional[str] = None,
    pure_veg: Optional[bool] = None,
    jain_only: Optional[bool] = None,
    open_now: Optional[bool] = None,
    limit: int = Query(default=120, ge=1, le=200),
):
    clauses: List[str] = []
    params: List[Any] = []
    if city and city.lower() != "all":
        clauses.append("LOWER(r.city) = LOWER(?)")
        params.append(city)
    if q:
        like = f"%{q.lower()}%"
        clauses.append("(LOWER(r.name) LIKE ? OR LOWER(r.locality) LIKE ? OR LOWER(r.cuisine_json) LIKE ?)")
        params.extend([like, like, like])
    if cuisine:
        clauses.append("LOWER(r.cuisine_json) LIKE ?")
        params.append(f"%{cuisine.lower()}%")
    if pure_veg is True:
        clauses.append("r.is_pure_veg = 1")
    if jain_only is True:
        clauses.append("r.has_jain_options = 1")

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT r.*, (SELECT COUNT(*) FROM dishes d WHERE d.restaurant_id = r.id) AS dish_count
        FROM restaurants r {where}
        ORDER BY COALESCE(r.rating, 0) DESC, r.id ASC
    """
    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    items = [serialize_restaurant(r) for r in rows]
    if open_now is not None:
        items = [r for r in items if r["isOpenNow"] == open_now]
    return {"restaurants": items[:limit], "total": len(items)}


@app.get("/api/v1/restaurants/{restaurant_id}")
def get_restaurant(restaurant_id: str):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT r.*, (SELECT COUNT(*) FROM dishes d WHERE d.restaurant_id = r.id) AS dish_count "
            "FROM restaurants r WHERE UPPER(r.id) = UPPER(?)",
            (restaurant_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Restaurant {restaurant_id} not found")
        dishes = conn.execute(
            "SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city "
            "FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id "
            "WHERE d.restaurant_id = ? ORDER BY d.category, d.price",
            (row["id"],),
        ).fetchall()
    rest = serialize_restaurant(row)
    rest["menu"] = [serialize_dish(d) for d in dishes]
    return rest


@app.get("/api/v1/dishes")
def list_dishes(
    q: Optional[str] = None,
    city: Optional[str] = None,
    restaurant_id: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    is_veg: Optional[bool] = None,
    is_jain: Optional[bool] = None,
    spice_level: Optional[str] = None,
    available: Optional[bool] = None,
    exclude_allergens: Optional[str] = None,
    ingredient: Optional[str] = None,
    limit: int = Query(default=60, ge=1, le=200),
):
    clauses: List[str] = []
    params: List[Any] = []
    if restaurant_id:
        clauses.append("UPPER(d.restaurant_id) = UPPER(?)")
        params.append(restaurant_id)
    if city and city.lower() != "all":
        clauses.append("LOWER(r.city) = LOWER(?)")
        params.append(city)
    if q:
        like = f"%{q.lower()}%"
        clauses.append("(LOWER(d.name) LIKE ? OR LOWER(d.category) LIKE ? OR LOWER(d.ingredients_json) LIKE ?)")
        params.extend([like, like, like])
    if min_price is not None:
        clauses.append("d.price >= ?")
        params.append(min_price)
    if max_price is not None:
        clauses.append("d.price <= ?")
        params.append(max_price)
    if is_veg is not None:
        clauses.append("d.is_veg = ?")
        params.append(1 if is_veg else 0)
    if is_jain is True:
        clauses.append("d.is_jain = 1")
    if spice_level and spice_level.lower() != "all":
        clauses.append("LOWER(d.spice_level) = LOWER(?)")
        params.append(spice_level)
    if available is not None:
        clauses.append("d.is_available = ?")
        params.append(1 if available else 0)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city
        FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
        {where}
        ORDER BY d.is_available DESC, d.price ASC
    """
    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    dishes = [serialize_dish(r) for r in rows]

    if exclude_allergens:
        blocked = [a.strip().lower() for a in exclude_allergens.split(",") if a.strip()]
        dishes = [
            d for d in dishes
            if not any(b in a.lower() for b in blocked for a in d["allergens"])
        ]
    if ingredient:
        target = ingredient.strip().lower()
        dishes = [d for d in dishes if any(target in i.lower() for i in d["ingredients"])]

    return {"dishes": dishes[:limit], "total": len(dishes)}


@app.get("/api/v1/dishes/{dish_id}")
def get_dish(dish_id: str):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city "
            "FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id "
            "WHERE UPPER(d.id) = UPPER(?)",
            (dish_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"Dish {dish_id} not found")
    return serialize_dish(row)


def build_cart(conn: sqlite3.Connection, user_id: str) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM carts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1",
        (user_id,),
    ).fetchone()
    if not row:
        cart_id = f"CRT-{uuid.uuid4().hex[:8].upper()}"
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "INSERT INTO carts (id, user_id, restaurant_id, updated_at) VALUES (?, ?, NULL, ?)",
            (cart_id, user_id, now),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM carts WHERE id = ?", (cart_id,)).fetchone()

    items_rows = conn.execute(
        "SELECT ci.quantity, ci.special_instructions, d.*, r.name AS restaurant_name "
        "FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id "
        "JOIN restaurants r ON r.id = d.restaurant_id WHERE ci.cart_id = ?",
        (row["id"],),
    ).fetchall()

    items = [
        {
            "dishId": r["id"],
            "restaurantId": r["restaurant_id"],
            "restaurantName": r["restaurant_name"],
            "dishName": r["name"],
            "unitPrice": float(r["price"]),
            "quantity": int(r["quantity"]),
            "lineTotal": round(float(r["price"]) * int(r["quantity"]), 2),
        }
        for r in items_rows
    ]
    subtotal = round(sum(i["lineTotal"] for i in items), 2)
    delivery_fee = 0.0 if not items or subtotal >= FREE_DELIVERY_THRESHOLD else DELIVERY_FEE
    tax = round(subtotal * GST_RATE, 2)
    return {
        "id": row["id"],
        "userId": user_id,
        "items": items,
        "itemCount": sum(i["quantity"] for i in items),
        "subtotal": subtotal,
        "deliveryFee": delivery_fee,
        "tax": tax,
        "total": round(subtotal + delivery_fee + tax, 2),
    }


@app.get("/api/v1/carts/{user_id}")
def get_cart(user_id: str):
    with get_conn() as conn:
        return build_cart(conn, user_id)


@app.post("/api/v1/carts/{user_id}/items")
def add_cart_item(user_id: str, payload: CartItemCreate):
    with get_conn() as conn:
        cart = build_cart(conn, user_id)
        dish = conn.execute("SELECT * FROM dishes WHERE UPPER(id) = UPPER(?)", (payload.dish_id,)).fetchone()
        if not dish:
            raise HTTPException(status_code=404, detail=f"Dish {payload.dish_id} not found")
        if not dish["is_available"]:
            raise HTTPException(status_code=400, detail=f"{dish['name']} is currently unavailable")
        conn.execute(
            "INSERT INTO cart_items (cart_id, dish_id, quantity, special_instructions) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(cart_id, dish_id) DO UPDATE SET quantity = MIN(20, quantity + excluded.quantity)",
            (cart["id"], dish["id"], payload.quantity, payload.special_instructions),
        )
        conn.execute(
            "UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?",
            (dish["restaurant_id"], datetime.now(timezone.utc).isoformat(), cart["id"]),
        )
        conn.commit()
        return build_cart(conn, user_id)


@app.patch("/api/v1/carts/{user_id}/items/{dish_id}")
def update_cart_item(user_id: str, dish_id: str, payload: CartItemUpdate):
    with get_conn() as conn:
        cart = build_cart(conn, user_id)
        if payload.quantity <= 0:
            conn.execute("DELETE FROM cart_items WHERE cart_id = ? AND UPPER(dish_id) = UPPER(?)", (cart["id"], dish_id))
        else:
            conn.execute(
                "UPDATE cart_items SET quantity = ? WHERE cart_id = ? AND UPPER(dish_id) = UPPER(?)",
                (payload.quantity, cart["id"], dish_id),
            )
        conn.commit()
        return build_cart(conn, user_id)
