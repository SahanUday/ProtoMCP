"""ProtoMCP – Landing Page."""

cl import from "@jac/runtime" { Link }
cl import from ..clientlib.seo { FAQ }
cl import from "lucide-react" {
    Zap, Wrench, MessageSquare, FolderOpen, Shield, Radio,
    ScrollText, Server, ArrowRight, Sparkles, Cable
}

cl {
    def FeatureCard(props: Any) -> JsxElement {
        icon = props.icon;
        title = props.title;
        description = props.description;

        return <div className="group relative bg-card border border-border rounded-xl p-6 hover:border-primary/30 transition-all duration-300 hover:shadow-lg hover:shadow-primary/5">
            <div className="flex items-start gap-4">
                <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary group-hover:bg-primary/15 transition-colors">
                    {icon}
                </div>
                <div>
                    <h3 className="text-sm font-semibold text-foreground mb-1">{title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
                </div>
            </div>
        </div>;
    }

    def ProtocolFlow() -> JsxElement {
        return <div className="flex items-center justify-center gap-3 sm:gap-6 py-10">
            <div className="flex flex-col items-center gap-2">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center animate-float">
                    <Sparkles size={22} className="text-primary"/>
                </div>
                <span className="text-xs text-muted-foreground font-medium">Client</span>
            </div>
            <div className="flex items-center gap-1">
                <div className="w-6 sm:w-10 h-px bg-gradient-to-r from-primary/60 to-primary/20"/>
                <Cable size={16} className="text-primary/50 animate-glow"/>
                <div className="w-6 sm:w-10 h-px bg-gradient-to-l from-primary/60 to-primary/20"/>
            </div>
            <div className="flex flex-col items-center gap-2">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center animate-float" style={{"animationDelay": "0.5s"}}>
                    <Server size={22} className="text-primary"/>
                </div>
                <span className="text-xs text-muted-foreground font-medium">MCP Server</span>
            </div>
            <div className="flex items-center gap-1">
                <div className="w-6 sm:w-10 h-px bg-gradient-to-r from-primary/60 to-primary/20"/>
                <Cable size={16} className="text-primary/50 animate-glow"/>
                <div className="w-6 sm:w-10 h-px bg-gradient-to-l from-primary/60 to-primary/20"/>
            </div>
            <div className="flex flex-col items-center gap-2">
                <div className="flex gap-1.5 sm:gap-2">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center animate-float" style={{"animationDelay": "1s"}}>
                        <Wrench size={22} className="text-primary"/>
                    </div>
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center animate-float" style={{"animationDelay": "1.3s"}}>
                        <MessageSquare size={22} className="text-primary"/>
                    </div>
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center animate-float" style={{"animationDelay": "1.6s"}}>
                        <FolderOpen size={22} className="text-primary"/>
                    </div>
                </div>
                <span className="text-xs text-muted-foreground font-medium">Capabilities</span>
            </div>
        </div>;
    }

    def:pub page -> JsxElement {
        return <div className="bg-background">
            <section className="relative overflow-hidden">
                <div className="absolute inset-0 bg-grid-pattern opacity-30"/>
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-primary/8 rounded-full blur-[100px] animate-glow"/>

                <div className="relative max-w-4xl mx-auto px-6 pt-20 pb-8 text-center">
                    <div className="inline-flex items-center gap-2 bg-primary/10 border border-primary/20 rounded-full px-4 py-1.5 mb-8">
                        <Zap size={14} className="text-primary"/>
                        <span className="text-sm font-medium text-primary">Model Context Protocol</span>
                    </div>

                    <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-foreground mb-6 leading-tight">
                        {"Explore, Test & Debug "}
                        <span className="text-primary">MCP Servers</span>
                    </h1>

                    <p className="text-lg text-muted-foreground max-w-2xl mx-auto mb-10 leading-relaxed">
                        {"The interactive lab for Model Context Protocol. Connect to any MCP server, "}
                        {"execute tools, invoke prompts, and browse resources — all from your browser."}
                    </p>

                    <div className="flex items-center justify-center gap-4 flex-wrap">
                        <Link to="/testmcp" className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-7 py-3 rounded-xl transition-all duration-200 shadow-lg shadow-primary/25 hover:shadow-primary/40 hover:scale-[1.02]">
                            <Zap size={16}/>
                            Launch Playground
                            <ArrowRight size={16}/>
                        </Link>
                    </div>

                    <ProtocolFlow/>
                </div>
            </section>

            <section className="max-w-5xl mx-auto px-6 pb-24">
                <div className="text-center mb-12">
                    <h2 className="text-2xl font-bold text-foreground mb-3">Everything you need to test MCP</h2>
                    <p className="text-muted-foreground">A complete toolkit for exploring Model Context Protocol servers</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <FeatureCard
                        icon={<Wrench size={18}/>}
                        title="Execute Tools"
                        description="Run server tools with auto-generated forms from JSON Schema. See results instantly."
                    />
                    <FeatureCard
                        icon={<MessageSquare size={18}/>}
                        title="Invoke Prompts"
                        description="Invoke contextual prompts with arguments and preview generated messages."
                    />
                    <FeatureCard
                        icon={<FolderOpen size={18}/>}
                        title="Browse Resources"
                        description="Browse exposed resources with content preview and MIME type detection."
                    />
                    <FeatureCard
                        icon={<Shield size={18}/>}
                        title="Multiple Auth Methods"
                        description="Support for Bearer tokens, API keys with custom headers, and Basic authentication."
                    />
                    <FeatureCard
                        icon={<Radio size={18}/>}
                        title="Multiple Transports"
                        description="Connect via Streamable HTTP or SSE (Legacy) transport protocols."
                    />
                    <FeatureCard
                        icon={<ScrollText size={18}/>}
                        title="Real-time Logs"
                        description="Watch every JSON-RPC request and response in real-time with timing data."
                    />
                </div>
            </section>

            <section className="max-w-4xl mx-auto px-6 pb-20">
                <h2 className="text-2xl font-bold text-foreground mb-4 text-center">What is ProtoMCP?</h2>
                <p className="text-muted-foreground leading-relaxed mb-4">
                    {"ProtoMCP is a free, open-source playground for the Model Context Protocol (MCP). "}
                    {"If you build or use MCP servers, it does for them what Postman does for REST APIs: "}
                    {"you connect to a server, see everything it exposes, try it out and see exactly what went over the wire."}
                </p>
                <p className="text-muted-foreground leading-relaxed">
                    {"It runs entirely in your browser, with nothing to install. It speaks both Streamable HTTP and legacy SSE, "}
                    {"supports bearer, API-key and basic authentication, and can connect several servers at once. "}
                    {"Agent Mode adds an LLM of your choice on top, so you can watch it plan and call your tools step by step."}
                </p>
            </section>

            <section className="max-w-5xl mx-auto px-6 pb-20">
                <h2 className="text-2xl font-bold text-foreground mb-8 text-center">How to test an MCP server in 3 steps</h2>
                <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 list-none p-0">
                    <li className="bg-card border border-border rounded-xl p-6">
                        <div className="text-primary font-bold text-sm mb-2">1. Connect</div>
                        <p className="text-sm text-muted-foreground leading-relaxed">Paste the server URL, pick Streamable HTTP or SSE and add authentication if needed.</p>
                    </li>
                    <li className="bg-card border border-border rounded-xl p-6">
                        <div className="text-primary font-bold text-sm mb-2">2. Explore</div>
                        <p className="text-sm text-muted-foreground leading-relaxed">ProtoMCP lists the tools, prompts and resources and builds an input form for each from its JSON Schema.</p>
                    </li>
                    <li className="bg-card border border-border rounded-xl p-6">
                        <div className="text-primary font-bold text-sm mb-2">3. Run and debug</div>
                        <p className="text-sm text-muted-foreground leading-relaxed">Execute calls, read results and inspect every JSON-RPC request and response with timing, or hand the tools to an AI agent.</p>
                    </li>
                </ol>
                <div className="flex items-center justify-center gap-4 flex-wrap mt-8">
                    <Link to="/testmcp?name=ProtoMCP&url=builtin%3A%2F%2Fprotomcp" className="inline-flex items-center gap-2 border border-border hover:border-primary/40 text-foreground font-medium px-5 py-2.5 rounded-xl transition-colors">
                        Try the built-in demo server
                        <ArrowRight size={14}/>
                    </Link>
                    <Link to="/mcpregistry" className="inline-flex items-center gap-2 border border-border hover:border-primary/40 text-foreground font-medium px-5 py-2.5 rounded-xl transition-colors">
                        Browse public MCP servers
                        <ArrowRight size={14}/>
                    </Link>
                </div>
            </section>

            <section className="max-w-3xl mx-auto px-6 pb-24">
                <h2 className="text-2xl font-bold text-foreground mb-8 text-center">Frequently asked questions</h2>
                <div className="flex flex-col gap-3">
                    {FAQ.map(
                        lambda (item: Any) -> Any { return
                            <details key={item.q} className="group bg-card border border-border rounded-xl px-5 py-4">
                                <summary className="cursor-pointer font-semibold text-foreground text-sm list-none flex items-center justify-between gap-4">
                                    {item.q}
                                    <span className="text-primary group-open:rotate-45 transition-transform text-lg leading-none">+</span>
                                </summary>
                                <p className="text-sm text-muted-foreground leading-relaxed mt-3">{item.a}</p>
                            </details>; }
                    )}
                </div>
            </section>

            <footer className="border-t border-border py-8">
                <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
                    <div className="flex items-center gap-2.5">
                        <img src="/assets/logo.png" alt="Jaseci" className="h-5 w-5 opacity-70"/>
                        <span>
                            {"Created by "}
                            <a href="https://github.com/SahanUday" target="_blank" rel="noopener noreferrer" className="text-foreground hover:text-primary transition-colors font-medium">Sahan Uday</a>
                            {" · Built with "}
                            <a href="https://jaseci.org" target="_blank" rel="noopener noreferrer" className="text-foreground hover:text-primary transition-colors font-medium">Jac</a>
                            {" with Jaseci Labs"}
                        </span>
                    </div>
                    <nav className="flex items-center gap-5">
                        <Link to="/docs" className="hover:text-foreground transition-colors">Docs</Link>
                        <Link to="/mcpregistry" className="hover:text-foreground transition-colors">MCP servers</Link>
                        <a href="https://github.com/SahanUday/ProtoMCP" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors">GitHub</a>
                    </nav>
                </div>
            </footer>
        </div>;
    }
}
