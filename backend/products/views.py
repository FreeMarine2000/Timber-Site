from django.db import transaction
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .emails import send_order_received_email
from .fx import RateUnavailable, rate_info
from .models import AccountProfile, Category, Product, OrderSnapshot, WoodSpecies
from .money import line_to_wire
from .pricing import PricingError, price_order
from .stock import OutOfStock, add_availability, reserve_stock
from .serializers import (
    CategorySerializer,
    OrderCreateSerializer,
    OrderDetailSerializer,
    OrderPublicSerializer,
    OrderQuoteSerializer,
    ProductSerializer,
    WoodSpeciesSerializer,
)


def infer_currency_from_request(request):
    country_code = (request.headers.get('X-Country-Code') or '').strip().upper()
    timezone = (request.headers.get('X-Timezone') or '').strip()
    locale = (request.headers.get('X-Locale') or request.headers.get('Accept-Language') or '').strip().lower()

    if country_code == 'IN':
        return OrderSnapshot.Currency.INR
    # Older browsers still report India's zone under its previous name.
    if timezone.startswith(('Asia/Kolkata', 'Asia/Calcutta')):
        return OrderSnapshot.Currency.INR

    locale_parts = [part.split(';')[0].strip() for part in locale.split(',') if part.strip()]
    if any(part.endswith('-in') or part.endswith('_in') for part in locale_parts):
        return OrderSnapshot.Currency.INR

    return OrderSnapshot.Currency.USD


class DisplayCurrencyMixin:
    """Catalogue prices in the currency asked for with ?currency=USD|INR (default USD)."""

    def get_serializer_context(self):
        context = super().get_serializer_context()
        currency = (self.request.query_params.get('currency') or 'USD').upper()
        if currency not in OrderSnapshot.Currency.values:
            raise ValidationError({"currency": ["Currency must be USD or INR."]})
        context["display_rate"] = rate_or_400(currency)
        return context


class CategoryViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer

class ProductViewSet(DisplayCurrencyMixin, viewsets.ReadOnlyModelViewSet):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    
    def get_queryset(self):
        # A fixed order: Postgres returns unordered rows in storage order, which
        # changes whenever a row is updated (every order updates stock), and
        # the home page features the first product.
        queryset = Product.objects.order_by('id')
        category = self.request.query_params.get('category', None)
        wood_type = self.request.query_params.get('wood_type', None)
        
        if category:
            queryset = queryset.filter(category__slug=category)
        if wood_type:
            queryset = queryset.filter(wood_type=wood_type)
            
        return queryset


class WoodSpeciesViewSet(DisplayCurrencyMixin, viewsets.ReadOnlyModelViewSet):
    queryset = WoodSpecies.objects.filter(is_active=True)
    serializer_class = WoodSpeciesSerializer
    lookup_field = 'key'
    pagination_class = None


def rate_or_400(currency):
    try:
        return rate_info(currency)
    except RateUnavailable as exc:
        raise ValidationError({"currency": [str(exc)]})


def price_items_or_400(items, currency):
    rate = rate_or_400(currency)
    try:
        return price_order(items, currency, rate.rate), rate
    except PricingError as exc:
        raise ValidationError({"items": [str(exc)]})


class OrderViewSet(viewsets.GenericViewSet):
    """Orders are priced here from the catalogue; client prices are ignored."""

    queryset = OrderSnapshot.objects.all()
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    lookup_field = 'reference'
    lookup_value_regex = '[0-9a-fA-F-]{36}'

    def get_throttles(self):
        self.throttle_scope = {'create': 'orders', 'quote': 'quotes'}.get(self.action)
        return super().get_throttles()

    def create(self, request):
        # Guests may order (that is not an account); an account must have
        # confirmed its email address first.
        if request.user.is_authenticated and not AccountProfile.for_user(request.user).email_verified:
            return Response(
                {
                    "detail": "Please confirm your email address before placing an order. "
                              "Check your inbox for the link, or ask for a new one.",
                    "code": "email_unverified",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        items = data.pop('items')
        priced, rate = price_items_or_400(items, data['currency'])

        try:
            with transaction.atomic():
                reserve_stock(priced["items"])
                order = OrderSnapshot.objects.create(
                    user=request.user if request.user.is_authenticated else None,
                    payload={"items": priced["items"]},
                    subtotal=priced["subtotal"].amount,
                    shipping=priced["shipping"].amount,
                    tax=priced["tax"].amount,
                    total=priced["total"].amount,
                    exchange_rate=rate.rate,
                    stock_reserved=True,
                    **data,
                )
        except OutOfStock as exc:
            return Response(
                {"detail": str(exc), "code": "out_of_stock", "product_id": exc.product.pk,
                 "available": exc.available},
                status=status.HTTP_409_CONFLICT,
            )
        email_sent = send_order_received_email(order)
        body = OrderDetailSerializer(order).data
        body["email_sent"] = email_sent
        return Response(body, status=status.HTTP_201_CREATED)

    def retrieve(self, request, reference=None):
        order = self.get_object()
        is_owner = request.user.is_authenticated and order.user_id == request.user.id
        serializer = OrderDetailSerializer if is_owner else OrderPublicSerializer
        return Response(serializer(order).data)

    @action(detail=False, methods=['post'])
    def quote(self, request):
        """Price a cart without saving it, so the cart page shows server totals."""
        serializer = OrderQuoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        currency = serializer.validated_data['currency']
        priced, rate = price_items_or_400(serializer.validated_data['items'], currency)
        return Response({
            "items": add_availability([line_to_wire(line, currency) for line in priced["items"]]),
            "subtotal": priced["subtotal"].as_json(),
            "shipping": priced["shipping"].as_json(),
            "tax": priced["tax"].as_json(),
            "tax_rate": str(priced["tax_rate"]),
            "total": priced["total"].as_json(),
            "currency": currency,
            **rate.as_json(),
        })

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def mine(self, request):
        orders = OrderSnapshot.objects.filter(user=request.user).prefetch_related('status_changes')[:100]
        return Response(OrderDetailSerializer(orders, many=True).data)


class LocationCurrencyView(APIView):
    """Which currency to show this visitor, with the stored rate and its age.

    When the visitor's currency has no stored rate, prices are shown in USD and
    `unavailable_currency` says which currency could not be offered.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        wanted = infer_currency_from_request(request)
        try:
            rate = rate_info(wanted)
            unavailable = None
        except RateUnavailable:
            rate = rate_info(OrderSnapshot.Currency.USD)
            unavailable = wanted
        return Response({
            "currency": rate.currency,
            **rate.as_json(),
            "unavailable_currency": unavailable,
        })
