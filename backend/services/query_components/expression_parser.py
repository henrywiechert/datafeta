# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Parser for the SQL expressions of virtual columns.

Turns the text a user typed into a Pypika Term. Only what the grammar below
knows gets through: names become quoted identifiers, constants become escaped
literals, and functions come from a fixed table, so no part of the text reaches
the database as it is.

    or         := and (("OR" | "|") and)*
    and        := not (("AND" | "&") not)*
    not        := ("NOT" | "~") not | predicate
    predicate  := concat [comparison | IS [NOT] NULL | [NOT] (IN | LIKE | ILIKE | BETWEEN) ...]
    concat     := sum ("||" sum)*
    sum        := product (("+" | "-") product)*
    product    := unary (("*" | "/" | "%") unary)*
    unary      := ("-" | "+") unary | primary ["**" unary]
    primary    := number | text | name | function "(" ... ")" | CASE ... END | "(" or ")"

``==``, ``&``, ``|``, ``~``, ``**`` and ``CASE().when(condition, value).else_(value)``
are older spellings that saved columns still use.
"""

import re
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Tuple

from pypika import Case
from pypika.enums import Boolean
from pypika.functions import Function
from pypika.terms import (
    ArithmeticExpression,
    BasicCriterion,
    Bracket,
    ComplexCriterion,
    ContainsCriterion,
    Negative,
    Not,
    NullCriterion,
    NullValue,
    RangeCriterion,
    Term,
    ValueWrapper,
)


class ExpressionError(ValueError):
    """The expression cannot be used; the message is meant for its author."""


class Token(NamedTuple):
    kind: str  # 'number', 'text', 'name', 'quoted' ("x"), 'column' (`x`), 'op' or 'end'
    value: str
    raw: str


class FunctionSpec(NamedTuple):
    build: Callable[..., Term]
    min_args: int
    max_args: Optional[int]  # None: any number


_TOKEN = re.compile(
    r"""
      (?P<space>\s+)
    | (?P<comment>--|/\*|\*/|;)
    | (?P<number>\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.]) | \.\d+(?![\w.]))
    | (?P<text>'(?:''|\\.|[^'\\])*')
    | (?P<quoted>"(?:""|[^"])*")
    | (?P<column>`(?:``|[^`])*`)
    | (?P<name>[^\W\d]\w*(?:\.[^\W\d]\w*)*)
    | (?P<op><>|<=|>=|!=|==|\|\||\*\*|[-+*/%=<>()&|~,.])
    """,
    re.VERBOSE | re.DOTALL,
)

_RESERVED = frozenset({
    'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT', 'IS', 'NULL',
    'TRUE', 'FALSE', 'IN', 'BETWEEN', 'LIKE', 'ILIKE',
})

# The grammar has no place for statements; these only get a clearer message.
_FORBIDDEN = frozenset({
    'DROP', 'DELETE', 'INSERT', 'UPDATE', 'TRUNCATE', 'CREATE', 'ALTER',
    'GRANT', 'REVOKE', 'EXEC', 'EXECUTE', 'DECLARE', 'CURSOR',
})

_CONDITIONS = (BasicCriterion, ContainsCriterion, RangeCriterion, NullCriterion, Not)
_COMPARISONS = {'=', '==', '!=', '<>', '<', '<=', '>', '>='}
_CONSTANTS = {'NULL': None, 'TRUE': True, 'FALSE': False}
_ESCAPES = {'\\': '\\', "'": "'", '"': '"', 'n': '\n', 't': '\t', 'r': '\r'}


class StringConcat(Function):
    """``left || right``."""

    def __init__(self, left: Any, right: Any) -> None:
        super().__init__('CONCAT', left, right)

    def get_function_sql(self, **kwargs: Any) -> str:
        left, right = (arg.get_sql(**kwargs) for arg in self.args)
        return f'({left} || {right})'


def _unescape_text(raw: str) -> str:
    return re.sub(
        r"''|\\(.)",
        lambda m: "'" if m.group(1) is None else _ESCAPES.get(m.group(1), m.group(0)),
        raw[1:-1],
        flags=re.DOTALL,
    )


def _tokenize(expression: str) -> List[Token]:
    tokens: List[Token] = []
    position = 0
    while position < len(expression):
        match = _TOKEN.match(expression, position)
        if not match:
            char = expression[position]
            if char in '\'"`':
                raise ExpressionError(f"A closing {char} is missing.")
            rest = re.match(r'[\w.]+|.', expression[position:], re.DOTALL)
            raise ExpressionError(f"Unsupported syntax: {rest.group(0)}")
        position = match.end()
        kind, raw = match.lastgroup, match.group(0)
        if kind == 'space':
            continue
        if kind == 'comment':
            raise ExpressionError(f"Forbidden keyword in expression: {raw}")
        if kind == 'name' and raw.upper() in _FORBIDDEN:
            raise ExpressionError(
                f'Forbidden keyword in expression: {raw}. If it is a column, put it in double quotes.'
            )
        value = raw
        if kind == 'text':
            value = _unescape_text(raw)
        elif kind in ('quoted', 'column'):
            value = raw[1:-1].replace(raw[0] * 2, raw[0])
        tokens.append(Token(kind, value, raw))
    tokens.append(Token('end', '', ''))
    return tokens


def referenced_columns(expression: str, is_column: Callable[[str], bool]) -> List[str]:
    """The columns an expression reads, in the order they appear.

    ``is_column`` decides whether a double-quoted name is a column or a text,
    see ``ExpressionParser``. An expression that cannot be read has no columns.
    """
    try:
        tokens = _tokenize(expression)
    except ExpressionError:
        return []
    columns: List[str] = []
    for index, token in enumerate(tokens):
        if token.kind == 'name':
            if token.raw.upper() in _RESERVED or tokens[index + 1].raw == '(':
                continue
        elif token.kind != 'column' and not (token.kind == 'quoted' and is_column(token.value)):
            continue
        if token.value not in columns:
            columns.append(token.value)
    return columns


class ExpressionParser:
    """Parses one expression.

    Args:
        expression: The text to parse
        functions: The functions it may call, by upper-case name
        column: Returns the Term for a column name
        is_column: Whether a double-quoted name is a column. Texts belong in
            single quotes, but ``SPLIT(name, "_", 1)`` has always worked too.
    """

    def __init__(
        self,
        expression: str,
        functions: Dict[str, FunctionSpec],
        column: Callable[[str], Term],
        is_column: Callable[[str], bool],
    ) -> None:
        self._tokens = _tokenize(expression)
        self._position = 0
        self._functions = functions
        self._column = column
        self._is_column = is_column

    def parse(self) -> Term:
        try:
            result = self._or()
        except RecursionError:
            raise ExpressionError("The expression is nested too deeply.")
        if self._current.kind != 'end':
            raise self._unexpected()
        return _term(result)

    # --- Tokens ---

    @property
    def _current(self) -> Token:
        return self._tokens[self._position]

    def _advance(self) -> Token:
        token = self._current
        self._position += 1
        return token

    def _is_word(self, word: str, ahead: int = 0) -> bool:
        index = self._position + ahead
        if index >= len(self._tokens):
            return False
        token = self._tokens[index]
        return token.kind == 'name' and token.raw.upper() == word

    def _accept_word(self, word: str) -> bool:
        if not self._is_word(word):
            return False
        self._position += 1
        return True

    def _accept(self, *operators: str) -> Optional[str]:
        token = self._current
        if token.kind != 'op' or token.raw not in operators:
            return None
        self._position += 1
        return token.raw

    def _expect(self, operator: str) -> None:
        if not self._accept(operator):
            raise self._unexpected(operator)

    def _expect_word(self, word: str) -> None:
        if not self._accept_word(word):
            raise self._unexpected(word)

    def _unexpected(self, expected: Optional[str] = None) -> ExpressionError:
        token = self._current
        wanted = f" {expected} is missing." if expected else ''
        if token.kind == 'end':
            return ExpressionError(f"The expression ends too early.{wanted}")
        previous = self._tokens[self._position - 1].raw if self._position else ''
        after = f" after {previous}" if previous else ''
        return ExpressionError(f"Unexpected {token.raw}{after}.{wanted}")

    # --- Conditions ---

    def _or(self) -> Any:
        left = self._and()
        while self._accept_word('OR') or self._accept('|'):
            left = ComplexCriterion(Boolean.or_, _term(left), _term(self._and()))
        return left

    def _and(self) -> Any:
        left = self._not()
        while self._accept_word('AND') or self._accept('&'):
            left = ComplexCriterion(Boolean.and_, _term(left), _term(self._not()))
        return left

    def _not(self) -> Any:
        if self._accept_word('NOT') or self._accept('~'):
            return Not(_term(self._not()))
        return self._predicate()

    def _predicate(self) -> Any:
        left = self._concat()
        token = self._current
        if token.kind == 'op' and token.raw in _COMPARISONS:
            self._advance()
            result = _compare(token.raw, _operand(left), _operand(self._concat()))
        elif self._accept_word('IS'):
            negated = self._accept_word('NOT')
            self._expect_word('NULL')
            result = _operand(left).notnull() if negated else _operand(left).isnull()
        else:
            negated = self._is_word('NOT')
            if negated:
                self._advance()
            if self._accept_word('IN'):
                result = _operand(left).isin(self._in_list())
            elif self._accept_word('LIKE'):
                result = _operand(left).like(_operand(self._concat()))
            elif self._accept_word('ILIKE'):
                result = _operand(left).ilike(_operand(self._concat()))
            elif self._accept_word('BETWEEN'):
                start = _operand(self._concat())
                self._expect_word('AND')
                result = _operand(left).between(start, _operand(self._concat()))
            elif negated:
                raise self._unexpected('IN, LIKE or BETWEEN')
            else:
                return left
            if negated:
                result = Not(result)
        if self._current.raw in _COMPARISONS:
            raise ExpressionError("Combine several comparisons with AND or OR.")
        return result

    def _in_list(self) -> List[Term]:
        self._expect('(')
        values = [_term(self._or())]
        while self._accept(','):
            values.append(_term(self._or()))
        self._expect(')')
        return values

    # --- Values ---

    def _concat(self) -> Any:
        left = self._sum()
        while self._accept('||'):
            left = StringConcat(_operand(left), _operand(self._sum()))
        return left

    def _sum(self) -> Any:
        left = self._product()
        while operator := self._accept('+', '-'):
            left = _calculate(operator, left, self._product())
        return left

    def _product(self) -> Any:
        left = self._unary()
        while operator := self._accept('*', '/', '%'):
            left = _calculate(operator, left, self._unary())
        return left

    def _unary(self) -> Any:
        if operator := self._accept('-', '+'):
            value = self._unary()
            if operator == '+':
                return value
            if _is_number(value):
                return -value
            value = _operand(value)
            # Without brackets the minus would only reach the first part: -a+b
            if isinstance(value, (ArithmeticExpression, Negative)):
                value = Bracket(value)
            return Negative(value)
        value = self._primary()
        if self._accept('**'):
            return _operand(value) ** _operand(self._unary())
        return value

    def _primary(self) -> Any:
        token = self._current
        if token.kind == 'number':
            self._advance()
            return int(token.raw) if token.raw.isdigit() else float(token.raw)
        if token.kind == 'text':
            self._advance()
            return ValueWrapper(token.value)
        if token.kind == 'column' or (token.kind == 'quoted' and self._is_column(token.value)):
            self._advance()
            return self._column(token.value)
        if token.kind == 'quoted':
            self._advance()
            return ValueWrapper(token.value)
        if self._accept('('):
            value = self._or()
            self._expect(')')
            return value
        if token.kind == 'name':
            return self._name()
        raise self._unexpected()

    def _name(self) -> Any:
        token = self._current
        word = token.raw.upper()
        if word == 'CASE':
            self._advance()
            return self._case_calls() if self._accept('(') else self._case()
        if word in _CONSTANTS:
            self._advance()
            value = _CONSTANTS[word]
            return NullValue() if value is None else ValueWrapper(value)
        if word in _RESERVED:
            raise self._unexpected()
        self._advance()
        return self._call(token.raw) if self._accept('(') else self._column(token.raw)

    def _call(self, name: str) -> Term:
        spec = self._functions.get(name.upper())
        if spec is None:
            raise ExpressionError(
                f"{name} is not a supported function. If it is a column, remove the brackets after it. "
                f"Supported: {', '.join(sorted(self._functions))}."
            )
        args = self._arguments()
        if len(args) < spec.min_args or (spec.max_args is not None and len(args) > spec.max_args):
            if spec.max_args is None:
                wanted = f"at least {spec.min_args}"
            elif spec.max_args == spec.min_args:
                wanted = str(spec.min_args)
            else:
                wanted = f"{spec.min_args} to {spec.max_args}"
            raise ExpressionError(f"{name.upper()} needs {wanted} value(s), but has {len(args)}.")
        return spec.build(*args)

    def _arguments(self) -> List[Term]:
        """The arguments up to the closing bracket; the opening one is already read."""
        if self._accept(')'):
            return []
        args = [_term(self._or())]
        while self._accept(','):
            args.append(_term(self._or()))
        self._expect(')')
        return args

    def _case(self) -> Term:
        """CASE WHEN condition THEN ... or CASE value WHEN constant THEN ..."""
        subject = None if self._is_word('WHEN') else self._or()
        case = Case()
        self._expect_word('WHEN')
        while True:
            condition = self._or()
            if subject is not None:
                condition = _compare('=', _operand(subject), _operand(condition))
            self._expect_word('THEN')
            case = case.when(_term(condition), _term(self._or()))
            if not self._accept_word('WHEN'):
                break
        if self._accept_word('ELSE'):
            case = case.else_(_term(self._or()))
        self._expect_word('END')
        return case

    def _case_calls(self) -> Term:
        """CASE().when(condition, value).else_(value), after the first bracket."""
        self._expect(')')
        case, has_when = Case(), False
        while self._accept('.'):
            method = self._advance().raw
            if method not in ('when', 'else_'):
                raise ExpressionError(f"Unsupported attribute in expression: .{method}")
            self._expect('(')
            args = self._arguments()
            if len(args) != (2 if method == 'when' else 1):
                raise ExpressionError(f"CASE().{method}(...) has the wrong number of values.")
            case = getattr(case, method)(*args)
            has_when = has_when or method == 'when'
        if not has_when:
            raise self._unexpected('WHEN')
        return case


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float))


def _term(value: Any) -> Term:
    return ValueWrapper(value) if _is_number(value) else value


def _operand(value: Any) -> Term:
    """A value to compare or calculate with: a condition needs brackets for that."""
    term = _term(value)
    return Bracket(term) if isinstance(term, _CONDITIONS) else term


def _compare(operator: str, left: Term, right: Term) -> Term:
    if operator in ('=', '=='):
        return left == right
    if operator in ('!=', '<>'):
        return left != right
    return {'<': left.lt, '<=': left.lte, '>': left.gt, '>=': left.gte}[operator](right)


def _calculate(operator: str, left: Any, right: Any) -> Any:
    # Constants are calculated here: 100000 * 100000 would overflow the
    # database's 32-bit integers before it is applied to a column.
    if _is_number(left) and _is_number(right):
        if operator == '+':
            return left + right
        if operator == '-':
            return left - right
        if operator == '*':
            return left * right
        if operator == '/' and right != 0:
            return left / right
    negative = right < 0 if _is_number(right) else isinstance(right, Negative)
    left, right = _operand(left), _operand(right)
    if negative and operator == '-':
        right = Bracket(right)  # two minus signs in a row start a comment
    if operator == '+':
        return left + right
    if operator == '-':
        return left - right
    if operator == '*':
        return left * right
    if operator == '/':
        return left / right
    return left % right
