import uuid
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

class Category(models.Model):
    name = models.CharField(max_length=100)
    slug = models.SlugField(unique=True)
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        verbose_name_plural = "Categories"
    
    def __str__(self):
        return self.name

class Product(models.Model):
    WOOD_TYPES = [
        ('hardwood', 'Hardwood'),
        ('softwood', 'Softwood'),
        ('exotic', 'Exotic'),
    ]
    
    name = models.CharField(max_length=200)
    slug = models.SlugField(unique=True)
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name='products')
    wood_type = models.CharField(max_length=20, choices=WOOD_TYPES)
    description = models.TextField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    unit = models.CharField(max_length=50, default='per board foot')
    # Units left to sell. Orders take stock when placed and return it if cancelled.
    stock = models.PositiveIntegerField(default=0)
    image = models.ImageField(upload_to='products/', blank=True, null=True)
    is_featured = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    def __str__(self):
        return self.name


class WoodSpecies(models.Model):
    """A species offered for custom-cut timber, priced per board foot (USD)."""

    key = models.SlugField(unique=True)
    name = models.CharField(max_length=100)
    price_per_board_foot = models.DecimalField(
        max_digits=8, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))],
        help_text="USD per board foot.",
    )
    color = models.CharField(max_length=7, default='#c19a6b')
    roughness = models.FloatField(default=0.7)
    # Parameters for the generated grain texture in the 3D configurator.
    grain = models.JSONField(default=dict, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = "Wood species"
        ordering = ['sort_order', 'name']

    def __str__(self):
        return self.name


class PricingSettings(models.Model):
    """Shop-wide pricing values, edited in Django admin. Exactly one row (pk=1).

    The row is created by a data migration. There are deliberately no defaults
    here: prices and rates live in the database, not in code.
    """

    tax_rate = models.DecimalField(
        max_digits=5,
        decimal_places=4,
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("1"))],
        help_text="Charged on the order subtotal, as a fraction: 0.0700 is 7%.",
    )
    exchange_rate_max_age_hours = models.PositiveIntegerField(
        validators=[MinValueValidator(1)],
        help_text="A stored exchange rate older than this is shown as stale.",
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Pricing settings"
        verbose_name_plural = "Pricing settings"

    def __str__(self):
        return "Pricing settings"

    def save(self, *args, **kwargs):
        self.pk = 1  # a singleton: every save updates the one row
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        try:
            return cls.objects.get(pk=1)
        except cls.DoesNotExist:
            raise ImproperlyConfigured("Pricing settings are missing: run `manage.py migrate`.")


class ShippingRule(models.Model):
    """A shipping charge in USD. The first active rule (by sort order) whose
    minimum subtotal the order reaches is the one charged."""

    name = models.CharField(max_length=100)
    amount_usd = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0"))],
    )
    min_subtotal_usd = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0"))],
        help_text="Applies when the order subtotal (USD) is at least this. Empty means any order.",
    )
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self):
        return self.name


class OrderSnapshot(models.Model):
    class Currency(models.TextChoices):
        USD = 'USD', 'USD'
        INR = 'INR', 'INR'

    class Status(models.TextChoices):
        RECEIVED = 'received', 'Received'
        CONFIRMED = 'confirmed', 'Confirmed'
        READY = 'ready', 'Ready'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    # The only status changes allowed. Completed and cancelled are final.
    TRANSITIONS = {
        Status.RECEIVED: {Status.CONFIRMED, Status.CANCELLED},
        Status.CONFIRMED: {Status.READY, Status.CANCELLED},
        Status.READY: {Status.COMPLETED, Status.CANCELLED},
        Status.COMPLETED: set(),
        Status.CANCELLED: set(),
    }

    reference = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='orders',
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.RECEIVED)
    customer_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=30, blank=True)
    address_line1 = models.CharField(max_length=200, blank=True)
    address_line2 = models.CharField(max_length=200, blank=True)
    city = models.CharField(max_length=100, blank=True)
    state = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    country = models.CharField(max_length=100, blank=True)
    # {"items": [...]} with every line priced by the server (see pricing.py).
    payload = models.JSONField()
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    shipping = models.DecimalField(max_digits=12, decimal_places=2)
    tax = models.DecimalField(max_digits=12, decimal_places=2)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.USD)
    # USD -> order currency rate used when the order was priced (1 for USD).
    exchange_rate = models.DecimalField(max_digits=12, decimal_places=6, default=1)
    # True while this order holds its products' stock. Orders placed before
    # stock tracking never took any, so cancelling them returns none.
    stock_reserved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Order {self.reference}"

    def can_transition_to(self, status):
        return status in self.TRANSITIONS.get(self.status, set())

    def transition_to(self, status, by=None, note=""):
        """Move the order to `status`, the one way any status changes.

        Locks the row and checks the change against TRANSITIONS, so two
        people acting on the same order cannot both apply a change. Records
        an OrderStatusChange. Raises InvalidTransition if it is not allowed.
        """
        from django.db import transaction  # local: keeps the import list short

        with transaction.atomic():
            order = OrderSnapshot.objects.select_for_update().get(pk=self.pk)
            if not order.can_transition_to(status):
                raise InvalidTransition(
                    f"Order {str(order.reference)[:8].upper()} is {order.get_status_display().lower()}; "
                    f"it cannot become {OrderSnapshot.Status(status).label.lower()}."
                )
            change = OrderStatusChange.objects.create(
                order=order, from_status=order.status, to_status=status,
                changed_by=by if getattr(by, "is_authenticated", False) else None, note=note,
            )
            order.status = status
            fields = ['status']
            if status == OrderSnapshot.Status.CANCELLED and order.stock_reserved:
                from .stock import release_stock

                release_stock(order.payload.get('items', []) if isinstance(order.payload, dict) else [])
                order.stock_reserved = False
                fields.append('stock_reserved')
            order.save(update_fields=fields)
            change.order = order
            # Only once the change is saved: a rolled-back change sends nothing,
            # and a mail failure never undoes the change.
            transaction.on_commit(change.notify_customer)
        self.status = status
        return change


class InvalidTransition(Exception):
    """A status change that OrderSnapshot.TRANSITIONS does not allow."""


class OrderStatusChange(models.Model):
    """One status change of an order: who, when, from what to what."""

    order = models.ForeignKey(OrderSnapshot, on_delete=models.CASCADE, related_name='status_changes')
    from_status = models.CharField(max_length=12, choices=OrderSnapshot.Status.choices)
    to_status = models.CharField(max_length=12, choices=OrderSnapshot.Status.choices)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    # Shown to the customer in the status email (e.g. why an order was cancelled).
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    # Whether the status email was handed to the mail server.
    email_sent = models.BooleanField(default=False)

    class Meta:
        ordering = ['created_at', 'id']

    def __str__(self):
        return f"{self.order}: {self.from_status} -> {self.to_status}"

    def notify_customer(self):
        from .emails import send_order_status_email  # emails renders templates; keep models import-light

        if send_order_status_email(self):
            self.email_sent = True
            self.save(update_fields=['email_sent'])


class ExchangeRateCache(models.Model):
    pair = models.CharField(max_length=16, unique=True, default="USD_INR")
    rate = models.DecimalField(max_digits=12, decimal_places=6)
    fetched_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.pair}: {self.rate}"


class AccountProfile(models.Model):
    """Per-account state that Django's User has no field for."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='account_profile',
    )
    # Set when the customer opens the link emailed at sign-up. Unverified
    # accounts can browse and get quotes but cannot place orders.
    email_verified_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Profile of {self.user}"

    @classmethod
    def for_user(cls, user):
        profile, _ = cls.objects.get_or_create(user=user)
        return profile

    @property
    def email_verified(self):
        return self.email_verified_at is not None
