from django.contrib import admin
from .models import (
    AccountProfile,
    Category,
    ExchangeRateCache,
    OrderSnapshot,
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


@admin.register(OrderSnapshot)
class OrderSnapshotAdmin(admin.ModelAdmin):
    list_display = ['reference', 'status', 'customer_name', 'email', 'total', 'currency', 'created_at']
    list_filter = ['status', 'currency']
    list_editable = ['status']
    search_fields = ['reference', 'email', 'customer_name']
    readonly_fields = ['reference', 'payload', 'subtotal', 'shipping', 'tax', 'total',
                       'currency', 'exchange_rate', 'created_at']


@admin.register(ExchangeRateCache)
class ExchangeRateCacheAdmin(admin.ModelAdmin):
    list_display = ['pair', 'rate', 'fetched_at']
    search_fields = ['pair']


@admin.register(AccountProfile)
class AccountProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'email_verified_at']
    search_fields = ['user__username', 'user__email']
    raw_id_fields = ['user']
