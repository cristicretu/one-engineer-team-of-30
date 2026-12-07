-- Small string helpers shared by the loaders and the board renderer.

local M = {}

function M.trim(s)
  return (s:gsub("^%s+", ""):gsub("%s+$", ""))
end

function M.pad(s, width, align)
  local gap = width - #s
  if gap <= 0 then return s end
  if align == "right" then
    return string.rep(" ", gap) .. s
  end
  return s .. string.rep(" ", gap)
end

function M.split_words(s)
  local out = {}
  for word in s:gmatch("%S+") do
    out[#out + 1] = word
  end
  return out
end

return M
