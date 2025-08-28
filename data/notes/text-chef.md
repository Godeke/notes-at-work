---
title: text-chef
created_at: Wed Aug 27 2025 15:51:48 GMT-0700 (Mountain Standard Time)
updated_at: 2025-08-28T15:04:14.990Z
---
# Purpose
Text Chef is intended to be a lightweight alternative to writing a full parser and template for common situations that are encountered when dealing with data from different sources.

# Input
The app is divided into an input pane (which can be typed, pasted into, or have a file loaded into it). The data needs to be formatted so there are separators between columns and terminators for the lines of data. Thus, under the input pane there is a "separator" box where the separators can be listed. (If multiple are listed, the columns will be created when *any* of the separators are encountered.) Then there is a "terminator" box, which will default to "\r\n" or "\r" based on the data provided.

# The template blocks
The second pane is the template area. This is a series of steps to be applied to the data. These are made up of blocks. The default blocks is "Per Line" and will be processed once for every line in the input. The other block type is "Once" and will be processed a single time for the entire file.

## The "Per Line" block in detail
When a per line block is place, the main section is an input box where the template text can be dropped. There are also a few configuration UI elements.

### "Per Line" configuration
* Start line (defaults to "First". Accepts an integer, reverts to "First" when cleared.)
* End Line (defaults to "Last", Accepts an integer, reverts to "Last" when cleared.)
* Stop when matches (defaults to empty, but if provided a line that matches will exit the block)
* Negative numbers count from the other end of the file (in other words Start line: "20" processes the *last* 20 lines).

## The "once" block in detail
This operates exactly the same as the per line, but specifies a single line or match
* Line (defaults to "First", accepts an integer, "First" and "Last". Reverts to "First" when cleared.
* Match (defaults to an empty string, accepts a string. Changes the meaning of "first" and "last" to the first and last match to the string provided. If a number is specified, it is the nth match (from start of file if positive, from back if negative).

# The Template

## Both block types use the same template syntax. 
* The separation of the input are assigned to $1, $2, etc.
* The full input appears in $0
* Indexes of $-1 count from the back, with -1 being the last input.
* The template uses $$ as the escape character to get a literal $.
* $n.functionName will allow for the application of various functions 
* ($-n.functionName should also work)
* Thus the matching pattern is \$-?(\d)+\.(\alpha)\(\)\w ($, optional -, digits, dot, alpha, ().

# The output

The output is the result of parsing the input, applying the templates in order.


