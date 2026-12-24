import css from './button.module.css'
export const Button = ({ className = '', children }) => <button className={`${css.btn} ${className}`}>{children}</button>
