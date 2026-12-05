"""ProtoMCP – entry point.

The UI is a Jac client app. There is no Jac server any more: the API (MCP proxy, LLM relay and
ProtoMCP's own /mcp server) lives in api/ as stateless serverless functions.
"""

cl import ".styles/globals.css";
cl import from "react" { useEffect }
cl import from .components.Analytics { Analytics }

# Google Analytics is disabled by default. Set this to your own GA4 measurement id (G-XXXXXXX)
# to enable it, and mirror it in utils/gtag.cl.jac.
cl glob GA_MEASUREMENT_ID: str = "";

cl {
    def:pub app(children: Any = None) -> Any {
        useEffect(
            lambda -> Any {
                # Dark mode init
                if not document.documentElement.classList.contains("dark")
                and not document.documentElement.classList.contains("light") {
                    document.documentElement.classList.add("dark");
                }

                # Google Analytics script injection (run once, only when an id is configured)
                if GA_MEASUREMENT_ID != "" and not window.ga_initialized {
                    window.ga_initialized = true;

                    script1 = document.createElement("script");
                    script1.setAttribute("async", "true");
                    script1.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_MEASUREMENT_ID;
                    document.head.appendChild(script1);

                    script2 = document.createElement("script");
                    script2.text = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','" + GA_MEASUREMENT_ID + "',{send_page_view:false});";
                    document.head.appendChild(script2);
                }

                return lambda -> None { };
            },
            []
        );
        return
            <div className="min-h-screen bg-background text-foreground">
                <Analytics/>
                {children}
            </div>;
    }
}
