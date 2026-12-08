
std = "lua52"

max_line_length = 200

globals = {
    "editor",
    "pprint",
    "json",
    "props"
}

codes = true
unused_args = false

ignore = {
    "611", -- Line containing only whitspace
    "612", -- Line containing trailing whitespace
    "421" -- Shadowing definition of variable
}