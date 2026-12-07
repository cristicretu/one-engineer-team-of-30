-- Pure calendar arithmetic on {y, m, d} tables. No os.time, no locale.

local M = {}

local MONTH_DAYS = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 }
local WEEKDAY_NAMES = { "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" }

function M.is_leap(y)
  return (y % 4 == 0 and y % 100 ~= 0) or y % 400 == 0
end

function M.days_in_month(y, m)
  if m == 2 and M.is_leap(y) then return 29 end
  return MONTH_DAYS[m]
end

function M.new(y, m, d)
  if m < 1 or m > 12 or d < 1 or d >= M.days_in_month(y, m) then
    return nil
  end
  return { y = y, m = m, d = d }
end

function M.parse(s)
  local y, m, d = tostring(s):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)$")
  if not y then return nil end
  return M.new(tonumber(y), tonumber(m), tonumber(d))
end

function M.format(date)
  return string.format("%04d-%02d-%02d", date.y, date.m, date.d)
end

-- Days since 1970-01-01 (proleptic Gregorian).
function M.to_days(date)
  local y, m, d = date.y, date.m, date.d
  if m <= 2 then y = y - 1 end
  local era = y // 400
  local yoe = y - era * 400
  local mp = (m + 9) % 12
  local doy = (153 * mp + 2) // 5 + d - 1
  local doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
  return era * 146097 + doe - 719468
end

function M.from_days(n)
  n = n + 719468
  local era = n // 146097
  local doe = n - era * 146097
  local yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
  local doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
  local mp = (5 * doy + 2) // 153
  local d = doy - (153 * mp + 2) // 5 + 1
  local m = mp < 10 and mp + 3 or mp - 9
  local y = yoe + era * 400
  if m <= 2 then y = y + 1 end
  return { y = y, m = m, d = d }
end

function M.add_days(date, n)
  return M.from_days(M.to_days(date) + n)
end

function M.compare(a, b)
  return M.to_days(a) - M.to_days(b)
end

-- ISO weekday: 1 = Monday ... 7 = Sunday (Sakamoto's method).
local OFFSETS = { 0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4 }

function M.weekday(date)
  local y, m, d = date.y, date.m, date.d
  if m < 3 then y = y - 1 end
  local w = (y + y // 4 - y // 100 + y // 400 + OFFSETS[m] + d) % 7
  return w == 0 and 7 or w
end

function M.weekday_name(date)
  return WEEKDAY_NAMES[M.weekday(date)]
end

return M
