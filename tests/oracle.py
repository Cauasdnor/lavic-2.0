"""Independent synthetic reference: starting balance plus dated ledger entries.
No LAVIC imports. Emits exact checked daily rows and extrema as JSON.
"""
from datetime import date, timedelta
import json

BASE = date(2026, 11, 18)
OPENING = 5_900_000
RESERVE = 2_000_000
LEDGER = {
    '2026-11-20': -100_000,
    '2026-11-21': -600_000,
    '2026-11-27': -1_000_000,
    '2026-11-28': -1_080_000,
    '2026-11-29': 220_000,
    '2026-12-01': 1_300_000,
}
PAYMENTS = {
    'none': {},
    'cash': {'2026-11-20': 4_000_000},
    'term': {'2027-01-17': 2_000_000, '2027-02-16': 2_000_000},
    'staged': {'2026-11-20': 2_000_000, '2026-12-20': 2_000_000},
}


def main():
    days = [(BASE + timedelta(days=n)).isoformat() for n in range(1, 31)]
    output = {}
    for option, payments in PAYMENTS.items():
        schedule = sorted(payments.items())
        daily = [(day, OPENING + sum(v for d, v in LEDGER.items() if d <= day)
                  - sum(v for d, v in schedule if d <= day)) for day in days]
        worst = min(daily, key=lambda entry: entry[1])
        output[option] = {'daily': daily, 'worst': worst, 'headroom': worst[1] - RESERVE,
                          'after': [(d, v) for d, v in schedule if d > days[-1]]}
    assert [x['headroom'] for x in output.values()] == [1_120_000, -2_880_000, 1_120_000, -880_000]
    assert all(x['worst'][0] == '2026-11-28' for x in output.values())
    print(json.dumps(output, separators=(',', ':')))


if __name__ == '__main__':
    main()
