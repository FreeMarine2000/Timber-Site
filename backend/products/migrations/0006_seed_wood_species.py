from django.db import migrations

# Placeholder USD rates per board foot: set real ones in Django admin.
SPECIES = [
    ("pine", "Yellow Pine", "6.00", "#e8d08f", 0.9,
     {"dark": "#b98a45", "density": 14, "contrast": 0.55, "wave": 0.6, "knots": 4}),
    ("cedar", "Western Red Cedar", "7.50", "#b5653c", 0.85,
     {"dark": "#7d3d20", "density": 20, "contrast": 0.5, "wave": 0.5, "knots": 5}),
    ("ash", "White Ash", "8.50", "#dfcfa8", 0.7,
     {"dark": "#9c8358", "density": 18, "contrast": 0.6, "wave": 0.3, "knots": 0}),
    ("maple", "Hard Maple", "9.00", "#ecd9b4", 0.55,
     {"dark": "#cfb383", "density": 34, "contrast": 0.2, "wave": 0.25, "knots": 0}),
    ("oak", "White Oak", "10.80", "#d9c39a", 0.7,
     {"dark": "#a58556", "density": 38, "contrast": 0.45, "wave": 0.35, "knots": 0}),
    ("cherry", "American Cherry", "12.00", "#a8552f", 0.5,
     {"dark": "#7a3519", "density": 26, "contrast": 0.3, "wave": 0.5, "knots": 1}),
    ("mahogany", "Genuine Mahogany", "14.00", "#8a3b24", 0.5,
     {"dark": "#5a2014", "density": 40, "contrast": 0.3, "wave": 0.2, "knots": 0}),
    ("walnut", "Black Walnut", "15.00", "#5d4037", 0.6,
     {"dark": "#2e1d17", "density": 22, "contrast": 0.5, "wave": 0.8, "knots": 1}),
    ("rosewood", "Indian Rosewood", "16.50", "#4a2a2a", 0.45,
     {"dark": "#1f0f12", "density": 28, "contrast": 0.65, "wave": 0.9, "knots": 0}),
    ("teak", "Burmese Teak", "18.00", "#b08850", 0.8,
     {"dark": "#6f4e25", "density": 30, "contrast": 0.5, "wave": 0.3, "knots": 0}),
]


def seed(apps, schema_editor):
    WoodSpecies = apps.get_model("products", "WoodSpecies")
    for order, (key, name, rate, color, roughness, grain) in enumerate(SPECIES):
        WoodSpecies.objects.get_or_create(
            key=key,
            defaults={
                "name": name,
                "price_per_board_foot": rate,
                "color": color,
                "roughness": roughness,
                "grain": grain,
                "sort_order": order,
            },
        )


class Migration(migrations.Migration):
    dependencies = [("products", "0005_woodspecies_alter_ordersnapshot_options_and_more")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
