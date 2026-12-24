"""Strict data contracts for comparative postings and material interpretation."""


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _money(value, floor):
    return type(value) is int and floor <= value <= 999_999_999


def _fields(row, expected):
    return isinstance(row, dict) and set(row) == expected


def _unique(rows, key):
    return len({r[key].strip() for r in rows}) == len(rows)


def validate_context(obj):
    """Validate schema, not academic correctness or the existence of original evidence."""
    if not isinstance(obj, dict) or obj.get('kind') not in ('evidence', 'ledger'):
        return ['experiment.kind must be evidence or ledger']
    if obj['kind'] == 'evidence':
        rows = obj.get('fragments')
        if (not _fields(obj, {'kind', 'fragments'}) or not isinstance(rows, list)
                or not 2 <= len(rows) <= 6):
            return ['experiment.evidence requires 2–6 fragments and no extra fields']
        for i, row in enumerate(rows):
            if (not _fields(row, {'text', 'principle', 'reason', 'limit'})
                    or not all(_text(v) for v in row.values())):
                return [f'experiment.fragments[{i}] requires text, principle, reason, limit as nonempty strings']
        return [] if _unique(rows, 'text') else ['experiment.fragments has duplicate text']

    if not _fields(obj, {'kind', 'accounts', 'cases'}):
        return ['experiment.ledger requires exactly kind, accounts, cases']
    accounts, cases = obj['accounts'], obj['cases']
    if not isinstance(accounts, list) or not 2 <= len(accounts) <= 6:
        return ['experiment.accounts requires 2–6 accounts']
    if not isinstance(cases, list) or not 2 <= len(cases) <= 5:
        return ['experiment.cases requires 2–5 independent cases']
    for i, account in enumerate(accounts):
        path = f'experiment.accounts[{i}]'
        if not _fields(account, {'name', 'side', 'opening'}) or not _text(account['name']):
            return [path + ' requires a name, side and opening']
        if account['side'] not in ('debit', 'credit'):
            return [path + '.side must be debit or credit']
        if not _money(account['opening'], 0):
            return [path + '.opening must be an integer of 0–999999999 yuan']
    if not _unique(accounts, 'name'):
        return ['experiment.accounts has duplicate names']
    names = {a['name'] for a in accounts}
    for i, row in enumerate(cases):
        path = f'experiment.cases[{i}]'
        keys = {'label', 'event', 'amount', 'debit', 'credit', 'why'}
        if not _fields(row, keys) or not all(_text(row[k]) for k in keys - {'amount'}):
            return [path + ' requires label, event, amount, debit, credit and why']
        if not _money(row['amount'], 1):
            return [path + '.amount must be an integer of 1–999999999 yuan']
        if row['debit'] == row['credit'] or not {row['debit'], row['credit']} <= names:
            return [path + ' requires two distinct account names in accounts']
    if not _unique(cases, 'label') or not _unique(cases, 'event'):
        return ['experiment.cases requires distinct labels and business scenarios']
    return []
