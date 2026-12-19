"""Quaternion / rotation helpers (numpy, batched).

Conventions used everywhere in this folder
  * right-handed coordinates, +Y up, +Z forward, +X = character's left (glTF / three.js / MakeHuman OBJ)
  * quaternions are stored (x, y, z, w) like glTF and THREE.Quaternion, Hamilton product,
    q rotates a column vector v as  v' = q v q^-1  ==  R(q) @ v
  * matrices are 3x3 acting on column vectors, R_world(child) = R_world(parent) @ R_local(child)
"""
import numpy as np


def normalize(v, eps=1e-12):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), eps)


def q_mul(a, b):
    a, b = np.asarray(a, float), np.asarray(b, float)
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by,
                     aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw,
                     aw * bw - ax * bx - ay * by - az * bz], -1)


def q_conj(q):
    q = np.asarray(q, float)
    return q * np.array([-1., -1., -1., 1.])


def q_rot(q, v):
    q, v = np.asarray(q, float), np.asarray(v, float)
    u, w = q[..., :3], q[..., 3:4]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


def q_to_mat(q):
    q = normalize(q)
    x, y, z, w = np.moveaxis(q, -1, 0)
    m = np.empty(q.shape[:-1] + (3, 3))
    m[..., 0, 0] = 1 - 2 * (y * y + z * z); m[..., 0, 1] = 2 * (x * y - z * w); m[..., 0, 2] = 2 * (x * z + y * w)
    m[..., 1, 0] = 2 * (x * y + z * w); m[..., 1, 1] = 1 - 2 * (x * x + z * z); m[..., 1, 2] = 2 * (y * z - x * w)
    m[..., 2, 0] = 2 * (x * z - y * w); m[..., 2, 1] = 2 * (y * z + x * w); m[..., 2, 2] = 1 - 2 * (x * x + y * y)
    return m


def mat_to_q(m):
    """Batched, numerically stable (Shepperd). Returns (x, y, z, w) with w >= 0."""
    m = np.asarray(m, float)
    shape = m.shape[:-2]
    m = m.reshape(-1, 3, 3)
    q = np.empty((len(m), 4))
    tr = m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]
    c = [tr, m[:, 0, 0], m[:, 1, 1], m[:, 2, 2]]
    k = np.argmax(np.stack(c, 1), 1)
    for case in range(4):
        i = np.nonzero(k == case)[0]
        if not len(i):
            continue
        a = m[i]
        if case == 0:
            s = np.sqrt(np.maximum(1 + tr[i], 1e-30)) * 2
            q[i] = np.stack([(a[:, 2, 1] - a[:, 1, 2]) / s, (a[:, 0, 2] - a[:, 2, 0]) / s, (a[:, 1, 0] - a[:, 0, 1]) / s, s / 4], 1)
        elif case == 1:
            s = np.sqrt(np.maximum(1 + a[:, 0, 0] - a[:, 1, 1] - a[:, 2, 2], 1e-30)) * 2
            q[i] = np.stack([s / 4, (a[:, 0, 1] + a[:, 1, 0]) / s, (a[:, 0, 2] + a[:, 2, 0]) / s, (a[:, 2, 1] - a[:, 1, 2]) / s], 1)
        elif case == 2:
            s = np.sqrt(np.maximum(1 + a[:, 1, 1] - a[:, 0, 0] - a[:, 2, 2], 1e-30)) * 2
            q[i] = np.stack([(a[:, 0, 1] + a[:, 1, 0]) / s, s / 4, (a[:, 1, 2] + a[:, 2, 1]) / s, (a[:, 0, 2] - a[:, 2, 0]) / s], 1)
        else:
            s = np.sqrt(np.maximum(1 + a[:, 2, 2] - a[:, 0, 0] - a[:, 1, 1], 1e-30)) * 2
            q[i] = np.stack([(a[:, 0, 2] + a[:, 2, 0]) / s, (a[:, 1, 2] + a[:, 2, 1]) / s, s / 4, (a[:, 1, 0] - a[:, 0, 1]) / s], 1)
    q = normalize(q)
    q = np.where(q[:, 3:4] < 0, -q, q)
    return q.reshape(shape + (4,))


def q_slerp(a, b, t):
    """Shortest-arc slerp, batched over leading dims; t broadcastable scalar/array."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.asarray(t, float)[..., None] if np.ndim(t) else np.array([[t]])[0]
    d = np.sum(a * b, -1, keepdims=True)
    b = np.where(d < 0, -b, b)
    d = np.abs(d).clip(0, 1)
    th = np.arccos(d)
    s = np.sin(th)
    near = s < 1e-6
    s = np.where(near, 1, s)
    wa = np.where(near, 1 - t, np.sin((1 - t) * th) / s)
    wb = np.where(near, t, np.sin(t * th) / s)
    return normalize(wa * a + wb * b)


def q_continuous(q):
    """Flip signs along axis 0 (time) so consecutive quaternions stay in the same hemisphere."""
    q = np.array(q, float)
    d = np.sum(q[1:] * q[:-1], -1)
    flip = np.cumprod(np.where(d < 0, -1., 1.), 0)
    q[1:] *= flip[..., None]
    return q


def axis_angle(axis, angle):
    axis = normalize(axis)
    x, y, z = axis
    c, s = np.cos(angle), np.sin(angle)
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


def rot_between(a, b):
    """Shortest-arc rotation matrix taking direction a onto direction b."""
    a, b = normalize(a), normalize(b)
    v, c = np.cross(a, b), float(a @ b)
    if c < -0.999999:
        axis = normalize(np.cross(a, [1, 0, 0]) if abs(a[0]) < .9 else np.cross(a, [0, 1, 0]))
        return axis_angle(axis, np.pi)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def frame(primary, secondary):
    """Right-handed orthonormal basis as matrix columns [p, s', p x s'].

    p  = normalised primary direction (kept exactly)
    s' = secondary direction with its component along p removed (Gram-Schmidt)
    """
    p = normalize(primary)
    s = np.asarray(secondary, float)
    s = normalize(s - p * (s @ p))
    return np.stack([p, s, np.cross(p, s)], 1)


def rot_log(R):
    """Rotation vector (axis * angle) of rotation matrices [...,3,3]."""
    q = mat_to_q(R)
    v, w = q[..., :3], q[..., 3]
    n = np.linalg.norm(v, axis=-1)
    ang = 2 * np.arctan2(n, w)
    return v / np.maximum(n, 1e-12)[..., None] * ang[..., None]


def angle_between(a, b):
    a, b = normalize(a), normalize(b)
    return np.degrees(np.arccos(np.clip(np.sum(a * b, -1), -1, 1)))


def rot_angle(R):
    """Rotation angle in degrees of matrices [...,3,3]."""
    tr = np.trace(R, axis1=-2, axis2=-1)
    return np.degrees(np.arccos(np.clip((tr - 1) / 2, -1, 1)))


def swing_twist(q, axis):
    """Decompose q = swing * twist with twist about `axis` (unit, in the bone's own frame).
    Returns (swing, twist, signed twist angle in radians)."""
    q = np.asarray(q, float)
    axis = normalize(axis)
    p = np.sum(q[..., :3] * axis, -1, keepdims=True) * axis
    tw = np.concatenate([p, q[..., 3:4]], -1)
    n = np.linalg.norm(tw, axis=-1, keepdims=True)
    tw = np.where(n < 1e-9, np.array([0, 0, 0, 1.]), tw / np.maximum(n, 1e-12))
    sw = q_mul(q, q_conj(tw))
    ang = 2 * np.arctan2(np.sum(tw[..., :3] * axis, -1), tw[..., 3])
    ang = (ang + np.pi) % (2 * np.pi) - np.pi
    return sw, tw, ang
