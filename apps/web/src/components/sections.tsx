import type {ReactNode} from "react";import Link from "next/link";import {Icon} from "./icon";
export function Heading({eyebrow,title,children}:{eyebrow:string;title:string;children?:ReactNode}){return <section className="page-heading"><div className="container"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{children&&<p>{children}</p>}</div></section>}
export function Action({href,children,secondary=false}:{href:string;children:ReactNode;secondary?:boolean}){return <Link className={"btn "+(secondary?"btn-outline":"btn-red")} href={href}>{children}<Icon name="arrow" size={17}/></Link>}
export function Empty({title,children}:{title:string;children?:ReactNode}){return <div className="empty"><Icon name="search" size={24}/><h2>{title}</h2>{children&&<p>{children}</p>}</div>}
