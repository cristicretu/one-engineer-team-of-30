-- Small string helpers shared by the loaders and the board renderer.

local M = {}

local UNICODE_SPACES = { "\194\160", "\226\128\135", "\226\128\175" }

local function strip_unicode_space(s)
  for _, sp in ipairs(UNICODE_SPACES) do
    if s:sub(1, #sp) == sp then s = s:sub(#sp + 1) end
    if s:sub(-#sp) == sp then s = s:sub(1, -#sp - 1) end
  end
  return s
end

function M.trim(s)
  local prev
  repeat
    prev = s
    s = strip_unicode_space((s:gsub("^%s+", ""):gsub("%s+$", "")))
  until s == prev
  return s
end

local FOLD = {
  ["ă"] = "a", ["Ă"] = "a", ["â"] = "a", ["Â"] = "a", ["î"] = "i", ["Î"] = "i",
  ["ș"] = "s", ["Ș"] = "s", ["ş"] = "s", ["Ş"] = "s",
  ["ț"] = "t", ["Ț"] = "t", ["ţ"] = "t", ["Ţ"] = "t",
}

-- Key used to compare names typed by people with names in the data.
function M.fold(s)
  s = M.trim(s):gsub("%s+", " ")
  s = s:gsub("[\192-\255][\128-\191]*", function(ch) return FOLD[ch] end)
  return s:lower()
end

function M.pad(s, width, align)
  local gap = width - utf8.len(s)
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
