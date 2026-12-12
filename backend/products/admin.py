from django.contrib import admin
from .models import Category, Product, OrderSnapshot, ExchangeRateCache, WoodSpecies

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
