import { createUserSchema, updateUserSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { UsersService } from './users.service.js';

/** `/api/users`: Admins see, add and change the users of their organisation. */
export function usersRoutes(users: UsersService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('users.manage'));

  router.get('/', async (req, res) => {
    res.json(await users.list(currentSession(req).actor));
  });

  router.post('/', async (req, res) => {
    const input = parseInput(createUserSchema, req.body);
    const user = await users.create(currentSession(req).actor, input, req.requestId);
    res.status(201).json(user);
  });

  router.patch('/:id', async (req, res) => {
    const userId = parseId(req.params.id);
    const input = parseInput(updateUserSchema, req.body);
    res.json(await users.update(currentSession(req).actor, userId, input, req.requestId));
  });

  return router;
}
