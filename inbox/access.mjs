// Run only from the VPS console. Passwords are never passed on the command line.
import { token, digest, hashPassword, transaction, run } from './db.mjs'
const [, , action, login] = process.argv
if (!/^[a-z][a-z0-9._-]{2,31}$/.test(login || '') || !['add','reset','revoke'].includes(action)) {
  console.error('node access.mjs add|reset|revoke LOGIN')
  process.exit(1)
}
if (action === 'revoke') {
  if (!run('DELETE FROM staff WHERE login=?',login).changes) throw Error('Unknown user')
} else {
  if (!process.stdout.isTTY) throw Error('Use an interactive terminal')
  const password = token().slice(0,26), salt = token()
  const verifier = await hashPassword(password,salt)
  transaction(() => {
    if (action === 'add') run('INSERT INTO staff VALUES(?,?,?)',login,salt,verifier)
    else if (!run('UPDATE staff SET salt=?,verifier=? WHERE login=?',salt,verifier,login).changes) {
      throw Error('Unknown user')
    }
    run('DELETE FROM sessions WHERE login=?',login)
    run('DELETE FROM login_limits WHERE bucket=?','account:'+digest(login))
  })
  console.log('Логин:', login, '\nПароль (сохраните в менеджере паролей):',password)
}
