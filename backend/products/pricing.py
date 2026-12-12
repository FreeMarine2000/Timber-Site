"""Server-side pricing. The browser never decides what an order costs.

Catalogue prices, species rates and shipping rules are in USD in the
database; the tax rate is in PricingSettings. Money is Decimal throughout and
carries its currency (see money.py). Prices are worked out in USD and converted
once, per line, so the saved parts of an order always add up to its saved total.
"""
import math
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from .models import PricingSettings, Product, ShippingRule, WoodSpecies
from .money import Money

CENT = Decimal("0.01")
BF_PLACES = Decimal("0.001")

MAX_LINES = 50
MAX_PIECES_PER_LINE = 200
MAX_POLYGON_POINTS = 64
MAX_QUANTITY = 999
MAX_LENGTH_FT = Decimal("24")
MAX_WIDTH_IN = Decimal("48")
MAX_THICKNESS_IN = Decimal("24")
MAX_COORD_IN = Decimal("600")


class PricingError(ValueError):
    """The submitted items cannot be priced (bad shape, unknown product...)."""


def shipping_usd_for(subtotal_usd):
    """The charge of the first active shipping rule this USD subtotal reaches."""
    for rule in ShippingRule.objects.filter(is_active=True):
        if rule.min_subtotal_usd is None or subtotal_usd >= rule.min_subtotal_usd:
            return rule.amount_usd
    raise PricingError("Shipping is not available for this order. Please contact us.")


def money(value):
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def _number(value, name, low, high):
    """Parse a positive measurement and check it is within (low, high]."""
    if isinstance(value, bool):
        raise PricingError(f"{name} must be a number.")
    try:
        number = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        raise PricingError(f"{name} must be a number.")
    if not number.is_finite() or number <= low or number > high:
        raise PricingError(f"{name} must be more than {low} and at most {high}.")
    return number


def _quantity(value, name="quantity"):
    if isinstance(value, bool) or not isinstance(value, int):
        raise PricingError(f"{name} must be a whole number.")
    if value < 1 or value > MAX_QUANTITY:
        raise PricingError(f"{name} must be between 1 and {MAX_QUANTITY}.")
    return value


def board_feet_rect(length_ft, width_in, thickness_in):
    return Decimal(length_ft) * Decimal(width_in) * Decimal(thickness_in) / 12


def board_feet_log(length_ft, diameter_in):
    # Cylinder volume in cubic inches / 144.
    radius = Decimal(diameter_in) / 2
    return Decimal(str(math.pi)) * radius * radius * Decimal(length_ft) * 12 / 144


def board_feet_polygon(points_in, thickness_in):
    """Board feet of a flat piece whose outline is `points_in` (inches)."""
    area2 = Decimal(0)
    count = len(points_in)
    for i in range(count):
        x1, y1 = points_in[i]
        x2, y2 = points_in[(i + 1) % count]
        area2 += x1 * y2 - x2 * y1
    return abs(area2) / 2 * Decimal(thickness_in) / 144


def board_feet_log_piece(points_in, diameter_in):
    """A piece cut lengthwise from a round log, seen from above.

    The outline is in inches; the wood fills about pi/4 of its bounding box
    across the round section, so an uncut log (outline = diameter x length)
    gives exactly the cylinder's board feet.
    """
    return board_feet_polygon(points_in, diameter_in) * Decimal(str(math.pi)) / 4


def _parse_points(raw_points):
    if not isinstance(raw_points, list) or not 3 <= len(raw_points) <= MAX_POLYGON_POINTS:
        raise PricingError(f"An outline needs 3 to {MAX_POLYGON_POINTS} points.")
    points = []
    for point in raw_points:
        if not isinstance(point, (list, tuple)) or len(point) != 2:
            raise PricingError("Each outline point must be [x, y] in inches.")
        points.append(tuple(
            _number(value, "outline coordinate", -MAX_COORD_IN - 1, MAX_COORD_IN)
            for value in point
        ))
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    width = max(xs) - min(xs)
    length = max(ys) - min(ys)
    if width > MAX_WIDTH_IN or length > MAX_LENGTH_FT * 12:
        raise PricingError("Outline is larger than the largest piece we cut.")
    return points, width, length


def _price_piece(piece):
    """Validate one piece and return (clean_piece, board_feet incl. quantity)."""
    if not isinstance(piece, dict):
        raise PricingError("Each piece must be an object.")
    shape = piece.get("shape", "rect")
    quantity = _quantity(piece.get("quantity", 1), "piece quantity")
    clean = {"shape": shape, "quantity": quantity}
    name = piece.get("name")
    if isinstance(name, str) and name.strip():
        clean["name"] = name.strip()[:80]

    if shape == "rect":
        length = _number(piece.get("length_ft"), "length_ft", 0, MAX_LENGTH_FT)
        width = _number(piece.get("width_in"), "width_in", 0, MAX_WIDTH_IN)
        thick = _number(piece.get("thickness_in"), "thickness_in", 0, MAX_THICKNESS_IN)
        clean.update(length_ft=str(length), width_in=str(width), thickness_in=str(thick))
        feet = board_feet_rect(length, width, thick)
    elif shape == "log":
        length = _number(piece.get("length_ft"), "length_ft", 0, MAX_LENGTH_FT)
        diameter = _number(piece.get("diameter_in"), "diameter_in", 0, MAX_WIDTH_IN)
        clean.update(length_ft=str(length), diameter_in=str(diameter))
        feet = board_feet_log(length, diameter)
    elif shape in ("polygon", "log_piece"):
        if shape == "polygon":
            thick = _number(piece.get("thickness_in"), "thickness_in", 0, MAX_THICKNESS_IN)
        else:
            thick = _number(piece.get("diameter_in"), "diameter_in", 0, MAX_WIDTH_IN)
        points, width, length = _parse_points(piece.get("points"))
        if shape == "polygon":
            feet = board_feet_polygon(points, thick)
            clean["thickness_in"] = str(thick)
        else:
            feet = board_feet_log_piece(points, thick)
            clean["diameter_in"] = str(thick)
        if feet <= 0:
            raise PricingError("Outline has no area.")
        clean.update(
            points=[[float(x), float(y)] for x, y in points],
            length_ft=str((length / 12).quantize(BF_PLACES)),
            width_in=str(width.quantize(BF_PLACES)),
        )
    else:
        raise PricingError("Piece shape must be rect, log, polygon or log_piece.")

    feet = feet * quantity
    clean["board_feet"] = str(feet.quantize(BF_PLACES, rounding=ROUND_HALF_UP))
    return clean, feet


def _price_custom_line(item, species_by_key):
    species = species_by_key.get(item.get("species"))
    if species is None:
        raise PricingError("Unknown wood species.")
    pieces = item.get("pieces")
    if not isinstance(pieces, list) or not 1 <= len(pieces) <= MAX_PIECES_PER_LINE:
        raise PricingError(f"A custom item needs 1 to {MAX_PIECES_PER_LINE} pieces.")

    clean_pieces = []
    feet = Decimal(0)
    for piece in pieces:
        clean, piece_feet = _price_piece(piece)
        clean_pieces.append(clean)
        feet += piece_feet

    # Optional allowance for offcuts and mistakes (calculator), in percent.
    waste = Decimal(0)
    if item.get("waste_percent") not in (None, 0, "0", ""):
        waste = _number(item.get("waste_percent"), "waste_percent", 0, Decimal("100"))
    feet = (feet * (1 + waste / 100)).quantize(BF_PLACES, rounding=ROUND_HALF_UP)

    unit_price = money(feet * species.price_per_board_foot)
    if unit_price <= 0:
        raise PricingError("Custom item is too small to price.")
    label = item.get("label")
    label = label.strip()[:80] if isinstance(label, str) and label.strip() else "Custom cut"
    source = item.get("source")
    return {
        "kind": "custom",
        "source": source if source in ("configurator", "calculator") else "custom",
        "name": f"{label} ({species.name})",
        "species": species.key,
        "species_name": species.name,
        "rate_per_board_foot_usd": str(species.price_per_board_foot),
        "board_feet": str(feet),
        "waste_percent": str(waste),
        "pieces": clean_pieces,
        "unit_price_usd": unit_price,
    }


def price_order(items, currency="USD", rate=Decimal("1")):
    """Price `items` from the catalogue, species rates, shipping rules and tax.

    `rate` converts USD into `currency`. Returns a dict with the `currency`,
    `items` (priced lines in the stored format: amounts as decimal strings in
    the order currency) and Money `subtotal`, `shipping`, `tax`, `total`.
    Raises PricingError when anything cannot be priced.
    """
    if not isinstance(items, list) or not items:
        raise PricingError("The order has no items.")
    if len(items) > MAX_LINES:
        raise PricingError(f"An order can have at most {MAX_LINES} lines.")
    rate = Decimal(rate)

    product_ids = set()
    for item in items:
        if not isinstance(item, dict):
            raise PricingError("Each item must be an object.")
        if item.get("kind", "product") == "product":
            product_id = item.get("product_id")
            if isinstance(product_id, bool) or not isinstance(product_id, int):
                raise PricingError("product_id must be a whole number.")
            product_ids.add(product_id)
    products = Product.objects.in_bulk(product_ids)
    species_by_key = {s.key: s for s in WoodSpecies.objects.filter(is_active=True)}

    lines = []
    subtotal = Money.zero(currency)
    subtotal_usd = Money.zero("USD")  # chooses the shipping rule, whatever the order currency
    for item in items:
        quantity = _quantity(item.get("quantity", 1))
        kind = item.get("kind", "product")
        if kind == "product":
            product = products.get(item["product_id"])
            if product is None:
                raise PricingError("A product in your cart is no longer available.")
            line = {
                "kind": "product",
                "product_id": product.id,
                "name": product.name,
                "wood_type": product.wood_type,
                "unit": product.unit,
                "unit_price_usd": product.price,
            }
        elif kind == "custom":
            line = _price_custom_line(item, species_by_key)
        else:
            raise PricingError("Item kind must be product or custom.")

        unit_price_usd = Money(line.pop("unit_price_usd"), "USD").rounded()
        subtotal_usd += unit_price_usd * quantity
        unit_price = unit_price_usd.convert(currency, rate)
        line_total = unit_price * quantity
        subtotal += line_total
        if "rate_per_board_foot_usd" in line:
            rate_usd = Money(Decimal(line["rate_per_board_foot_usd"]), "USD")
            line["rate_per_board_foot"] = str(rate_usd.convert(currency, rate).amount)
        line.update(quantity=quantity, unit_price=str(unit_price.amount), line_total=str(line_total.amount))
        lines.append(line)

    shipping = Money(shipping_usd_for(subtotal_usd.amount), "USD").convert(currency, rate)
    tax_rate = PricingSettings.load().tax_rate
    tax = (subtotal * tax_rate).rounded()
    return {
        "currency": currency,
        "tax_rate": tax_rate,
        "items": lines,
        "subtotal": subtotal,
        "shipping": shipping,
        "tax": tax,
        "total": subtotal + shipping + tax,
    }
