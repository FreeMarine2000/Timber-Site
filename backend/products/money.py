"""Money: a Decimal amount that always carries its currency.

Amounts are rounded to the cent (half up) whenever they are converted or
rounded explicitly, and arithmetic between different currencies is refused.
On the wire every amount is {"amount": "12.34", "currency": "USD"}, the amount
as a string so no JSON encoder ever turns it into a float.
"""
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
CURRENCIES = ("USD", "INR")


@dataclass(frozen=True)
class Money:
    amount: Decimal
    currency: str

    def __post_init__(self):
        if not isinstance(self.amount, Decimal):
            raise TypeError(f"Money amount must be a Decimal, not {type(self.amount).__name__}.")
        if self.currency not in CURRENCIES:
            raise ValueError(f"Unsupported currency {self.currency!r}.")

    @classmethod
    def zero(cls, currency):
        return cls(Decimal("0.00"), currency)

    def rounded(self):
        return Money(self.amount.quantize(CENT, rounding=ROUND_HALF_UP), self.currency)

    def convert(self, currency, rate):
        """This amount in `currency` at `rate` (units of `currency` per unit of ours), to the cent."""
        return Money(self.amount * Decimal(rate), currency).rounded()

    def _same(self, other):
        if not isinstance(other, Money):
            return NotImplemented
        if other.currency != self.currency:
            raise ValueError(f"Cannot combine {self.currency} and {other.currency}.")
        return other

    def __add__(self, other):
        other = self._same(other)
        if other is NotImplemented:
            return other
        return Money(self.amount + other.amount, self.currency)

    def __mul__(self, factor):
        if isinstance(factor, (Money, float)):
            return NotImplemented  # no money * money, and never floats
        return Money(self.amount * Decimal(factor), self.currency)

    __rmul__ = __mul__

    def __str__(self):
        return f"{self.amount} {self.currency}"

    def as_json(self):
        return {"amount": str(self.rounded().amount), "currency": self.currency}


# Money fields of a priced order line, as stored in OrderSnapshot.payload
# (plain decimal strings). None means "in the order's currency".
LINE_MONEY_FIELDS = {
    "unit_price": None,
    "line_total": None,
    "rate_per_board_foot": None,
    "rate_per_board_foot_usd": "USD",
}


def line_to_wire(line, order_currency):
    """A stored order line with each amount as a Money object for the API."""
    wire = dict(line)
    for key, currency in LINE_MONEY_FIELDS.items():
        if line.get(key) is not None:
            wire[key] = Money(Decimal(str(line[key])), currency or order_currency).as_json()
    return wire
