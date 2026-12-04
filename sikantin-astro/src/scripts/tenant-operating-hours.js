function parseTimeMinutes(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

function getJakartaMinuteOfDay(now) {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(now);
    const part = (type) => Number(parts.find((item) => item.type === type)?.value);
    const hour = part('hour');
    const minute = part('minute');
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
    return hour * 60 + minute;
}

export function isTenantOpenAt(tenant, now = new Date()) {
    const open = parseTimeMinutes(tenant?.jam_buka);
    const close = parseTimeMinutes(tenant?.jam_tutup);
    if (open === null || close === null) return tenant?.status_buka === true;

    const overrideUntil = Date.parse(tenant.override_until || '');
    if (Number.isFinite(overrideUntil) && overrideUntil > now.getTime()) {
        return tenant.status_buka === true;
    }

    const current = getJakartaMinuteOfDay(now);
    if (current === null || open === close) return tenant.status_buka === true;
    return open < close
        ? current >= open && current < close
        : current >= open || current < close;
}

export function formatTenantOperatingHours(tenant) {
    const open = parseTimeMinutes(tenant?.jam_buka);
    const close = parseTimeMinutes(tenant?.jam_tutup);
    if (open === null || close === null) return '—';

    const format = (minutes) =>
        `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    return `${format(open)} - ${format(close)} WIB`;
}
