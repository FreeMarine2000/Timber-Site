"""Stock for catalogue products.

An order takes its products' stock when it is placed, and gives it back if it
is cancelled. Custom cuts and logs, priced from the wood species, are cut to
order and have no stock.
"""
from collections import Counter

from django.db.models import F

from .models import Product


class OutOfStock(Exception):
    def __init__(self, product, available):
        self.product = product
        self.available = available
        super().__init__(
            f"Only {available} of {product.name} left." if available > 0
            else f"{product.name} is out of stock."
        )


def quantities_by_product(lines):
    """Total quantity per product id; the same product can be on two lines."""
    totals = Counter()
    for line in lines:
        if line.get("kind", "product") == "product" and line.get("product_id") is not None:
            totals[line["product_id"]] += int(line.get("quantity", 1))
    return totals


def reserve_stock(lines):
    """Take stock for every product line, or none at all.

    Call inside transaction.atomic(): on OutOfStock the caller's transaction
    rolls back the lines already taken. Each update only succeeds while
    enough stock is left, so two orders racing for the last board cannot
    both get it.
    """
    for product_id, quantity in sorted(quantities_by_product(lines).items()):
        taken = Product.objects.filter(pk=product_id, stock__gte=quantity).update(stock=F("stock") - quantity)
        if not taken:
            product = Product.objects.filter(pk=product_id).first()
            if product is None:
                raise OutOfStock(Product(name="A product in your cart"), 0)
            raise OutOfStock(product, product.stock)


def release_stock(lines):
    """Give back what reserve_stock took. Deleted products are skipped."""
    for product_id, quantity in quantities_by_product(lines).items():
        Product.objects.filter(pk=product_id).update(stock=F("stock") + quantity)


def add_availability(wire_lines):
    """Mark each product line of a quote with the stock left (null for custom)."""
    wanted = quantities_by_product(wire_lines)
    stock = dict(Product.objects.filter(pk__in=wanted).values_list("pk", "stock"))
    for line in wire_lines:
        if line.get("kind") == "product":
            available = stock.get(line["product_id"], 0)
            line["available"] = available
            line["in_stock"] = wanted[line["product_id"]] <= available
        else:
            line["available"] = None
            line["in_stock"] = True
    return wire_lines
