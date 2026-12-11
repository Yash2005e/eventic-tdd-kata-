class PricingPolicy:
    """Pure domain pricing policy with demand-scarcity surge multipliers."""

    @staticmethod
    def calculate_unit_price(base_price: float, seats_available: int, initial_seats: int) -> float:
        if initial_seats <= 0 or seats_available <= 0:
            return round(base_price, 2)

        remaining_ratio = seats_available / initial_seats
        if remaining_ratio < 0.10:
            multiplier = 1.30
        elif remaining_ratio < 0.25:
            multiplier = 1.15
        else:
            multiplier = 1.00

        return round(base_price * multiplier, 2)
