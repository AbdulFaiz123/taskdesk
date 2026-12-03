// The person's to-do list (server/todos.ts): their own to-dos and groups. The to-dos of done cards stay on their task
// (`POST /api/tasks/:id/todo`, which also takes due, remind, group and text).
//   GET    /api/todos                 { todos, groups }
//   POST   /api/todos                 { text, notes?, group?, due?, remind?, taskId? } → the to-do
//   POST   /api/todos/:id             the fields to change (also done: true|false) → the to-do
//   DELETE /api/todos/:id
//   POST   /api/todos/groups          { name } → the group (an existing one of that name, if there is one)
//   POST   /api/todos/groups/:id      { name?, color? }
//   DELETE /api/todos/groups/:id      its to-dos stay, without a group
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { addGroup, addTodo, listTodos, removeGroup, removeTodo, updateGroup, updateTodo } from '../todos.ts';

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'todos') return false;
    const person = ctx.person;
    try {
      if (parts.length === 2) {
        if (method === 'GET') return json(res, 200, listTodos(person));
        if (method === 'POST') return json(res, 200, addTodo(person, await readBody(req)));
      }
      if (parts[2] === 'groups') {
        if (parts.length === 3 && method === 'POST') return json(res, 200, addGroup(person, (await readBody(req)).name));
        if (parts.length === 4 && method === 'POST') return json(res, 200, updateGroup(person, parts[3], await readBody(req)));
        if (parts.length === 4 && method === 'DELETE') {
          removeGroup(person, parts[3]);
          return json(res, 200, { ok: true });
        }
      } else if (parts.length === 3) {
        if (method === 'POST' || method === 'PATCH') return json(res, 200, updateTodo(person, parts[2], await readBody(req)));
        if (method === 'DELETE') {
          removeTodo(person, parts[2]);
          return json(res, 200, { ok: true });
        }
      }
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
    return json(res, 404, { error: 'Not found' });
  });
}
