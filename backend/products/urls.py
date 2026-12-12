from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    CategoryViewSet,
    LocationCurrencyView,
    OrderViewSet,
    ProductViewSet,
    WoodSpeciesViewSet,
)

router = DefaultRouter()
router.register(r'categories', CategoryViewSet)
router.register(r'products', ProductViewSet)
router.register(r'species', WoodSpeciesViewSet)
router.register(r'orders', OrderViewSet)

urlpatterns = [
    path('location/currency/', LocationCurrencyView.as_view(), name='location-currency'),
    path('', include(router.urls)),
]
