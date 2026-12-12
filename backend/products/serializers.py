from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import AccountProfile, Category, Product, OrderSnapshot, WoodSpecies
from .money import Money, line_to_wire
from .pricing import MAX_LINES

User = get_user_model()


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'name', 'slug', 'description']


class DisplayPriceField(serializers.Field):
    """A USD catalogue price shown as Money in the visitor's currency.

    The view puts `display_rate` (an fx.RateInfo) in the serializer context.
    """

    def __init__(self, **kwargs):
        kwargs["read_only"] = True
        super().__init__(**kwargs)

    def to_representation(self, value):
        rate = self.context["display_rate"]
        return Money(value, "USD").convert(rate.currency, rate.rate).as_json()


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    price = DisplayPriceField()

    class Meta:
        model = Product
        fields = ['id', 'name', 'slug', 'category', 'category_name', 'wood_type',
                  'description', 'price', 'unit', 'stock', 'image', 'is_featured',
                  'created_at']


class WoodSpeciesSerializer(serializers.ModelSerializer):
    price_per_board_foot = DisplayPriceField()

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
    status_history = serializers.SerializerMethodField()

    class Meta:
        model = OrderSnapshot
        fields = ['reference', 'status', 'status_history', 'items', 'subtotal', 'shipping', 'tax',
                  'total', 'currency', 'email', 'created_at']

    def get_status_history(self, obj):
        """Each status the order reached, and when. Staff and notes stay private."""
        steps = [{"status": OrderSnapshot.Status.RECEIVED, "at": obj.created_at}]
        steps += [{"status": c.to_status, "at": c.created_at} for c in obj.status_changes.all()]
        return [{"status": s["status"], "at": serializers.DateTimeField().to_representation(s["at"])} for s in steps]

    def get_items(self, obj):
        payload = obj.payload if isinstance(obj.payload, dict) else {}
        return [line_to_wire(line, obj.currency) for line in payload.get('items', [])]

    def to_representation(self, obj):
        data = super().to_representation(obj)
        for key in ('subtotal', 'shipping', 'tax', 'total'):
            data[key] = Money(getattr(obj, key), obj.currency).as_json()
        return data


class OrderDetailSerializer(OrderPublicSerializer):
    """The owner's view of their own order."""

    class Meta(OrderPublicSerializer.Meta):
        fields = OrderPublicSerializer.Meta.fields + [
            'customer_name', 'phone', 'address_line1', 'address_line2', 'city',
            'state', 'postal_code', 'country',
        ]


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=150)
    password = serializers.CharField(write_only=True, max_length=128)

    def validate_email(self, value):
        email = value.strip().lower()
        if User.objects.filter(username__iexact=email).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return email

    def validate(self, attrs):
        candidate = User(username=attrs['email'], email=attrs['email'], first_name=attrs['name'])
        try:
            validate_password(attrs['password'], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': list(exc.messages)})
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(
            username=validated_data['email'],
            email=validated_data['email'],
            password=validated_data['password'],
            first_name=validated_data['name'].strip(),
        )


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, max_length=128)


class UserSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source='first_name')
    email_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'name', 'email', 'email_verified']

    def get_email_verified(self, user):
        return AccountProfile.for_user(user).email_verified


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=150)


class EmailLinkSerializer(serializers.Serializer):
    """The two parts of an emailed link: who (uid) and proof (token)."""

    uid = serializers.CharField(max_length=64)
    token = serializers.CharField(max_length=128)


class PasswordResetConfirmSerializer(EmailLinkSerializer):
    password = serializers.CharField(write_only=True, max_length=128)
