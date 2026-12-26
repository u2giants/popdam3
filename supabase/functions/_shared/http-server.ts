/** The runtime's own server. Kept behind this name because many tests replace it. */
export const serve = (handler: (req: Request) => Response | Promise<Response>) => Deno.serve(handler);
