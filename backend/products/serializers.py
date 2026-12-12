from rest_framework import serializers

from .models import Category, Product, OrderSnapshot, WoodSpecies
from .pricing import MAX_LINES

class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'name', 'slug', 'description']


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)

    class Meta:
        model = Product
        fields = ['id', 'name', 'slug', 'category', 'category_name', 'wood_type',
                  'description', 'price', 'unit', 'stock', 'image', 'is_featured',
                  'created_at']


class WoodSpeciesSerializer(serializers.ModelSerializer):
    class Meta:
        model = WoodSpecies
        fields = ['key', 'name', 'price_per_board_foot', 'color', 'roughness', 'grain']


class OrderItemsField(serializers.ListField):
    """Raw cart lines. Their content is validated and priced in pricing.py."""

    child = serializers.DictField()
    allow_empty = False
    max_length = MAX_LINES


class OrderQuoteSerializer(serializers.Serializer):
    items = OrderItemsField()
    currency = serializers.ChoiceField(choices=OrderSnapshot.Currency.choices)


class OrderCreateSerializer(OrderQuoteSerializer):
    customer_name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True)
    address_line1 = serializers.CharField(max_length=200)
    address_line2 = serializers.CharField(max_length=200, required=False, allow_blank=True)
    city = serializers.CharField(max_length=100)
    state = serializers.CharField(max_length=100, required=False, allow_blank=True)
    postal_code = serializers.CharField(max_length=20)
    country = serializers.CharField(max_length=100)


class OrderPublicSerializer(serializers.ModelSerializer):
    """What anyone holding the order reference may see (no address or phone)."""

    items = serializers.SerializerMethodField()

    class Meta:
        model = OrderSnapshot
        fields = ['reference', 'status', 'items', 'subtotal', 'shipping', 'tax',
                  'total', 'currency', 'email', 'created_at']

    def get_items(self, obj):
        payload = obj.payload if isinstance(obj.payload, dict) else {}
        return payload.get('items', [])


class OrderDetailSerializer(OrderPublicSerializer):
    """The owner's view of their own order."""

    class Meta(OrderPublicSerializer.Meta):
        fields = OrderPublicSerializer.Meta.fields + [
            'customer_name', 'phone', 'address_line1', 'address_line2', 'city',
            'state', 'postal_code', 'country',
        ]

