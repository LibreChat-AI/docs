import type { SVGProps } from 'react'

export default function ModAPIIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" {...props}>
      <image className="dark:hidden" href="/images/providers/modapi-light.svg" width="256" height="256" />
      <image className="hidden dark:block" href="/images/providers/modapi-dark.svg" width="256" height="256" />
    </svg>
  )
}
