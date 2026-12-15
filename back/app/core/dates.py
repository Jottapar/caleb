from datetime import date, datetime
from zoneinfo import ZoneInfo

# Solo Colombia: "hoy" es el dia en Bogota, no el del servidor (que puede estar en UTC)
COLOMBIA_TIMEZONE = ZoneInfo("America/Bogota")


def today_in_colombia() -> date:
    """El dia de hoy en Bogota. Entre las 7 p. m. y la medianoche, en UTC ya es el dia siguiente."""
    return datetime.now(COLOMBIA_TIMEZONE).date()
