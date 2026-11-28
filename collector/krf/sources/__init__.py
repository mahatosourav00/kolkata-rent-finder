from . import magicbricks, propertywala, squareyards, telegram

ADAPTERS = {
    "magicbricks": magicbricks.fetch,
    "squareyards": squareyards.fetch,
    "propertywala": propertywala.fetch,
    "telegram": telegram.fetch,
}
