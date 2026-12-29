"""The angles and distances of a design, the same on every computer: a map's code has to give the same map on all of them
(tb_mapcode.py). The last digits of what a system's own mathematics answers are not the same everywhere, so they go."""
import math

DIGITS = 9


def cos(a):
    return round(math.cos(a), DIGITS)


def sin(a):
    return round(math.sin(a), DIGITS)


def atan2(y, x):
    return round(math.atan2(y, x), DIGITS)


def hypot(x, y):
    return round(math.hypot(x, y), DIGITS)


def power(a, b):
    return round(math.pow(a, b), DIGITS)
