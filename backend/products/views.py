import json
import logging
from datetime import timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from urllib import request as urlrequest

from django.conf import settings
from django.contrib.auth import authenticate
from django.core.cache import cache
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .emails import send_order_received_email
from .models import Category, Product, OrderSnapshot, ExchangeRateCache, WoodSpecies
from .pricing import PricingError, price_order
from .serializers import (
    CategorySerializer,
    LoginSerializer,
    OrderCreateSerializer,
    OrderDetailSerializer,
    OrderPublicSerializer,
    OrderQuoteSerializer,
    ProductSerializer,
    RegisterSerializer,
    UserSerializer,
    WoodSpeciesSerializer,
)

logger = logging.getLogger(__name__)

TWOPLACES = Decimal("0.01")
SIXPLACES = Decimal("0.000001")
WEEKLY_REFRESH = timedelta(days=7)
FX_PAIR = "USD_INR"
FX_URL = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR"
# After a failed fetch, do not try the network again for this long.
FX_RETRY_AFTER = 60 * 60
FX_FAILED_KEY = "fx_usd_inr_fetch_failed"


def get_default_usd_to_inr_rate():
    raw_rate = getattr(settings, "USD_TO_INR_RATE", "83.00")
    try:
        rate = Decimal(str(raw_rate))
    except (InvalidOperation, ValueError):
        rate = Decimal("83.00")

    if rate <= 0:
        return Decimal("83.00")
    return rate


def fetch_live_usd_to_inr_rate():
    req = urlrequest.Request(FX_URL, headers={"User-Agent": "timber-backend/1.0"})
    with urlrequest.urlopen(req, timeout=5) as response:
        payload = json.loads(response.read().decode("utf-8"))

    rate = payload.get("rates", {}).get("INR")
    if rate is None:
        raise ValueError("INR rate missing in FX response.")
    return Decimal(str(rate)).quantize(SIXPLACES, rounding=ROUND_HALF_UP)


def get_usd_to_inr_rate(force_refresh=False):
    now = timezone.now()
    cached = ExchangeRateCache.objects.filter(pair=FX_PAIR).first()

    if not force_refresh and cached and (now - cached.fetched_at) < WEEKLY_REFRESH:
        return Decimal(cached.rate), False, cached.fetched_at

    if force_refresh or not cache.get(FX_FAILED_KEY):
        try:
            live_rate = fetch_live_usd_to_inr_rate()
            cached, _ = ExchangeRateCache.objects.update_or_create(
                pair=FX_PAIR, defaults={"rate": live_rate}
            )
            return live_rate, True, cached.fetched_at
        except Exception:
            # Network errors come in many types (URLError, RemoteDisconnected,
            # timeouts, bad JSON). Any of them means: use the last known rate.
            logger.warning("USD/INR rate refresh failed; using the last known rate.", exc_info=True)
            cache.set(FX_FAILED_KEY, True, FX_RETRY_AFTER)

    if cached:
        return Decimal(cached.rate), False, cached.fetched_at
    fallback_rate = get_default_usd_to_inr_rate().quantize(SIXPLACES, rounding=ROUND_HALF_UP)
    return fallback_rate, False, None


def get_effective_rate(currency):
    if currency == OrderSnapshot.Currency.INR:
        rate, _, _ = get_usd_to_inr_rate()
        return rate
    return Decimal("1")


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


class CategoryViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer

class ProductViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    
    def get_queryset(self):
        queryset = Product.objects.all()
        category = self.request.query_params.get('category', None)
        wood_type = self.request.query_params.get('wood_type', None)
        
        if category:
            queryset = queryset.filter(category__slug=category)
        if wood_type:
            queryset = queryset.filter(wood_type=wood_type)
            
        return queryset


class WoodSpeciesViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = WoodSpecies.objects.filter(is_active=True)
    serializer_class = WoodSpeciesSerializer
    lookup_field = 'key'
    pagination_class = None


def price_items_or_400(items, currency):
    rate = get_effective_rate(currency)
    try:
        return price_order(items, rate), rate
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
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        items = data.pop('items')
        priced, rate = price_items_or_400(items, data['currency'])

        order = OrderSnapshot.objects.create(
            user=request.user if request.user.is_authenticated else None,
            payload={"items": priced["items"]},
            subtotal=priced["subtotal"],
            shipping=priced["shipping"],
            tax=priced["tax"],
            total=priced["total"],
            exchange_rate=rate,
            **data,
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
            "items": priced["items"],
            "subtotal": str(priced["subtotal"]),
            "shipping": str(priced["shipping"]),
            "tax": str(priced["tax"]),
            "total": str(priced["total"]),
            "currency": currency,
            "rate": str(rate),
        })

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def mine(self, request):
        orders = OrderSnapshot.objects.filter(user=request.user)[:100]
        return Response(OrderDetailSerializer(orders, many=True).data)


class AuthThrottleMixin:
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'


def auth_response(user, status_code=status.HTTP_200_OK):
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data}, status=status_code)


class RegisterView(AuthThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return auth_response(serializer.save(), status.HTTP_201_CREATED)


class LoginView(AuthThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data['email'].strip().lower(),
            password=serializer.validated_data['password'],
        )
        if user is None:
            return Response(
                {"detail": "Email or password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return auth_response(user)


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class LocationCurrencyView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        currency = infer_currency_from_request(request)
        if currency == OrderSnapshot.Currency.INR:
            rate, refreshed, fetched_at = get_usd_to_inr_rate()
            return Response(
                {
                    "currency": currency,
                    "rate": str(rate),
                    "refreshed": refreshed,
                    "fetched_at": fetched_at.isoformat() if fetched_at else None,
                }
            )
        return Response({"currency": currency, "rate": "1", "refreshed": False, "fetched_at": None})
