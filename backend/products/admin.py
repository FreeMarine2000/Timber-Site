from django.contrib import admin, messages
from .models import (
    AccountProfile,
    Category,
    ExchangeRateCache,
    InvalidTransition,
    OrderSnapshot,
    OrderStatusChange,
    PricingSettings,
    Product,
    ShippingRule,
    WoodSpecies,
)

@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ['name', 'slug', 'created_at']
    prepopulated_fields = {'slug': ('name',)}

@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ['name', 'category', 'wood_type', 'price', 'stock', 'is_featured']
    list_filter = ['category', 'wood_type', 'is_featured']
    prepopulated_fields = {'slug': ('name',)}
    search_fields = ['name', 'description']


@admin.register(WoodSpecies)
class WoodSpeciesAdmin(admin.ModelAdmin):
    list_display = ['name', 'key', 'price_per_board_foot', 'is_active', 'sort_order']
    list_editable = ['price_per_board_foot', 'is_active', 'sort_order']
    prepopulated_fields = {'key': ('name',)}


@admin.register(PricingSettings)
class PricingSettingsAdmin(admin.ModelAdmin):
    """One row, seeded by a migration: it can be edited but not added or deleted."""

    list_display = ['__str__', 'tax_rate', 'exchange_rate_max_age_hours', 'updated_at']
    readonly_fields = ['updated_at']

    def has_add_permission(self, request):
        return not PricingSettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(ShippingRule)
class ShippingRuleAdmin(admin.ModelAdmin):
    list_display = ['name', 'amount_usd', 'min_subtotal_usd', 'is_active', 'sort_order']
    list_editable = ['amount_usd', 'min_subtotal_usd', 'is_active', 'sort_order']


class OrderStatusChangeInline(admin.TabularInline):
    model = OrderStatusChange
    extra = 0
    can_delete = False
    fields = ['created_at', 'from_status', 'to_status', 'changed_by', 'note', 'email_sent']
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


def status_action(status, label):
    """An admin action that moves each selected order to `status`, where allowed."""

    def action(modeladmin, request, queryset):
        done, skipped = [], []
        for order in queryset:
            try:
                order.transition_to(status, by=request.user)
                done.append(order)
            except InvalidTransition as exc:
                skipped.append(str(exc))
        if done:
            modeladmin.message_user(request, f"{label}: {len(done)} order(s).", messages.SUCCESS)
        for reason in skipped:
            modeladmin.message_user(request, f"Skipped. {reason}", messages.WARNING)

    action.__name__ = f"mark_{status}"
    action.short_description = label
    return action


@admin.register(OrderSnapshot)
class OrderSnapshotAdmin(admin.ModelAdmin):
    """Status changes only through the actions, so every change follows
    OrderSnapshot.TRANSITIONS and is recorded."""

    list_display = ['reference', 'status', 'customer_name', 'email', 'total', 'currency', 'created_at']
    list_filter = ['status', 'currency']
    search_fields = ['reference', 'email', 'customer_name']
    readonly_fields = ['reference', 'status', 'stock_reserved', 'payload', 'subtotal', 'shipping',
                       'tax', 'total', 'currency', 'exchange_rate', 'created_at']
    raw_id_fields = ['user']
    inlines = [OrderStatusChangeInline]
    actions = [
        status_action(OrderSnapshot.Status.CONFIRMED, "Mark confirmed"),
        status_action(OrderSnapshot.Status.READY, "Mark ready"),
        status_action(OrderSnapshot.Status.COMPLETED, "Mark completed"),
        status_action(OrderSnapshot.Status.CANCELLED, "Cancel order"),
    ]

    def has_delete_permission(self, request, obj=None):
        # Orders are records, and deleting one would lose the stock it holds:
        # cancel it instead (that returns the stock and tells the customer).
        return False


@admin.register(ExchangeRateCache)
class ExchangeRateCacheAdmin(admin.ModelAdmin):
    list_display = ['pair', 'rate', 'fetched_at']
    search_fields = ['pair']


@admin.register(AccountProfile)
class AccountProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'email_verified_at']
    search_fields = ['user__username', 'user__email']
    raw_id_fields = ['user']
