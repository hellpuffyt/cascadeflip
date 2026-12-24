import Link from 'next/link'
import { Button } from './button'
import css from './one.module.css'
export default function One() { return <main className={css.main}><Button>One</Button><Link href="/two">two</Link></main> }
