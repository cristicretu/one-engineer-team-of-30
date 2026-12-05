-- Minimal CSV reader: comma separated, double-quoted fields may contain
-- commas, and "" inside quotes stands for a literal quote.

local M = {}

function M.parse_line(line)
  local fields, i, n = {}, 1, #line
  while true do
    if line:sub(i, i) == '"' then
      local buf, j = {}, i + 1
      while true do
        local c = line:sub(j, j)
        if c == "" then
          error("unterminated quoted field: " .. line)
        elseif c == '"' and line:sub(j + 1, j + 1) == '"' then
          buf[#buf + 1] = '"'
          j = j + 2
        elseif c == '"' then
          j = j + 1
          break
        else
          buf[#buf + 1] = c
          j = j + 1
        end
      end
      fields[#fields + 1] = table.concat(buf)
      i = j
    else
      local j = line:find(",", i, true) or n + 1
      fields[#fields + 1] = line:sub(i, j - 1)
      i = j
    end
    if i > n then break end
    i = i + 1
  end
  return fields
end

function M.read(path)
  local f, err = io.open(path, "r")
  if not f then error(err) end
  local header, rows = nil, {}
  for line in f:lines() do
    line = line:gsub("\r$", "")
    if line ~= "" and line:sub(1, 1) ~= "#" then
      local fields = M.parse_line(line)
      if not header then
        header = fields
      else
        local row = {}
        for k, name in ipairs(header) do
          row[name] = fields[k] or ""
        end
        rows[#rows + 1] = row
      end
    end
  end
  f:close()
  return rows, header
end

return M
