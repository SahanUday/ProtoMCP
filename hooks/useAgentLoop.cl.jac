"""useAgentLoop – drives Agent Mode from the browser.

The ReAct loop itself lives in clientlib/agent_loop.js:

  1. every model turn is one stateless POST to /api/llm (streamed NDJSON)
  2. tool calls go through /api/proxy, exactly like Explore mode
  3. approve / deny resolve a promise inside the running loop, so no server state is needed

Every event the loop emits is forwarded to addAgentTraceEvent, so the AgentTracePanel renders
unchanged. The 'final_response' event drives addChatMessage for chat history.

Event types (visible in the trace view):
  thought        – model text emitted before a tool call
  steps_done     – ReAct loop finished, final answer follows
  response_chunk – one streamed token of the answer
  usage          – token counts for one model call
  pending_confirmation – agent waiting for user approval (confirm_mode only)
"""

cl import from "react" { useRef }
cl import from ..store.mcp_store { useMcpStore }
cl import from ..store.llm_store { useLlmStore }
cl import from ..clientlib.agent_loop { createAgentRun }


# ── Auth header builder (mirrors useMcpClient) ────────────────────────────────
def _buildAuthHeaders(auth: Any) -> Any {
    h = {};
    if not auth {
        return h;
    }
    if auth.type == "bearer" and auth.value {
        h.Authorization = "Bearer " + auth.value;
    } elif auth.type == "apikey" and auth.value {
        key_name = auth.headerName or "X-API-Key";
        h[key_name] = auth.value;
    } elif auth.type == "basic" and auth.value {
        h.Authorization = "Basic " + auth.value;
    }
    return h;
}

# ── Session history helpers ───────────────────────────────────────────────────
def _buildHistoryEntry(
    cid: str, title: str, msgs: Any, trace: Any, tokenUsage: Any
) -> dict {
    return {
        "id": cid,
        "title": title,
        "createdAt": Date.now(),
        "messages": msgs,
        "trace": trace,
        "tokenUsage": tokenUsage
    };
}

def _prependHistory(hist: list, newEntry: dict, cid: str) -> Any {
    return hist.filter(lambda (s: dict) -> bool { return s.id != cid; }).concat(
        [newEntry]
    ).slice(
        0, 5
    );
}

def _removeFromHistory(hist: list, cid: str) -> Any {
    return hist.filter(lambda (s: dict) -> bool { return s.id != cid; });
}


# ── Hook ──────────────────────────────────────────────────────────────────────
def:pub useAgentLoop -> Any {
    mcpStore = useMcpStore();
    llmStore = useLlmStore();

    sessionIdRef = useRef(None);
    conversationIdRef = useRef("");
    runRef = useRef(None);
    firstMsgRef = useRef("");

    # ── Tool aggregation ──────────────────────────────────────────────────────
    def _buildServerConnections() -> Any {
        enabledTools = llmStore.llmConfig.enabledTools;
        return mcpStore.connections.filter(
            lambda (c: Any) -> Any { return c.status == "connected"; }
        ).map(
            lambda (c: Any) -> Any { tools = (c.capabilities?.tools or []).filter(
                lambda (t: Any) -> Any { return not enabledTools
                or enabledTools.includes(t.name); }
            );authHeaders = _buildAuthHeaders(c.auth);if c.sessionId {
                authHeaders["mcp-session-id"] = c.sessionId;
            }return {
                "id": c.id,
                "name": c.name,
                "url": c.url,
                "transport": c.transport or "streamable-http",
                "tools": tools,
                "headers": authHeaders
            }; }
        );
    }

    # ── Event dispatch ────────────────────────────────────────────────────────
    def _dispatchEvent(event: Any) -> None {
        if event.type == "usage" {
            llmStore.addTokenUsage((event.data or {}).usage or {});
        } elif event.type == "final_response" {
            # Clear streaming state then commit the final message.
            llmStore.setAgentStatus("");
            llmStore.clearStreamingContent();
            llmStore.addChatMessage(
                {"role": "assistant", "content": (event.data or {}).content or ""}
            );
        } elif event.type == "error" {
            llmStore.setAgentStatus("");
            llmStore.clearStreamingContent();
            llmStore.addChatMessage(
                {
                    "role": "system",
                    "content": (event.data or {}).error or "An error occurred",
                    "errorKind": (event.data or {}).errorKind
                }
            );
        } elif event.type == "pending_confirmation" {
            data = event.data or {};
            llmStore.setPendingConfirmation(
                {
                    "toolName": data.tool_name,
                    "toolArgs": data.arguments,
                    "serverName": data.server_name
                }
            );
        } elif event.type == "confirmation_resolved" {
            llmStore.setPendingConfirmation(None);
        } elif event.type == "thought" {
            llmStore.setAgentStatus("Thinking...");
        } elif event.type == "tool_call" {
            toolName = ((event.data or {}).name or "tool");
            llmStore.setAgentStatus(f"Using tool: {toolName}");
        } elif event.type == "tool_result" {
            llmStore.setAgentStatus("Processing result...");
        } elif event.type == "steps_done" {
            llmStore.setAgentStatus("Writing response...");
        } elif event.type == "response_chunk" {
            llmStore.appendStreamingContent((event.data or {}).content or "");
        }
        llmStore.addAgentTraceEvent(event);
    }

    # ── Public API ────────────────────────────────────────────────────────────
    async def runAgentLoop(connection: Any, userMessage: str) -> None {
        if llmStore.agentRunning {
            return;
        }
        if not conversationIdRef.current {
            conversationIdRef.current = crypto.randomUUID();
            firstMsgRef.current = userMessage;
            llmStore.setAgentSessionId(conversationIdRef.current);
        }

        llmStore.setAgentRunning(True);
        llmStore.setAgentStatus("Thinking...");
        llmStore.clearStreamingContent();
        llmStore.clearAgentTrace();

        sessionIdRef.current = crypto.randomUUID();

        userMsg = {"role": "user", "content": userMessage};
        chatHistorySnapshot = llmStore.chatMessages;
        llmStore.addChatMessage(userMsg);
        llmStore.addAgentTraceEvent(
            {
                "type": "user_message",
                "timestamp": Date.now(),
                "data": {"content": userMessage}
            }
        );

        run = createAgentRun(
            {
                "llmConfig": llmStore.llmConfig,
                "message": userMessage,
                "history": chatHistorySnapshot,
                "connections": _buildServerConnections(),
                "emit": lambda(ev: Any) -> None { _dispatchEvent(ev); },
                "clearStreaming": lambda -> None { llmStore.clearStreamingContent(); }
            }
        );
        runRef.current = run;
        try {
            await run.start();
        } except Exception as e {
            console.error("[useAgentLoop] run failed:", e);
        } finally {
            if runRef.current == run {
                runRef.current = None;
            }
            llmStore.setAgentRunning(False);
        }
    }

    def newSession() -> None {
        abortAgent();
        cid = conversationIdRef.current;
        if cid and firstMsgRef.current {
            newEntry = _buildHistoryEntry(
                cid,
                firstMsgRef.current,
                llmStore.chatMessages,
                llmStore.agentTrace,
                llmStore.totalTokenUsage
            );
            llmStore.setSessionHistory(
                _prependHistory(llmStore.sessionHistory, newEntry, cid)
            );
        }
        firstMsgRef.current = "";
        conversationIdRef.current = "";
        sessionIdRef.current = None;
        llmStore.clearChat();
        llmStore.setAgentSessionId("");
    }

    def deleteCurrentSession() -> None {
        abortAgent();
        cid = conversationIdRef.current;
        if cid {
            llmStore.setSessionHistory(
                _removeFromHistory(llmStore.sessionHistory, cid)
            );
        }
        firstMsgRef.current = "";
        conversationIdRef.current = "";
        sessionIdRef.current = None;
        llmStore.clearChat();
        llmStore.setAgentSessionId("");
    }

    async def deleteHistorySession(sessionId: str) -> None {
        llmStore.setSessionHistory(
            _removeFromHistory(llmStore.sessionHistory, sessionId)
        );
    }

    def loadSession(
        msgs: Any, trace: Any, tokenUsage: Any, sid: str, title: str
    ) -> None {
        abortAgent();
        cid = conversationIdRef.current;
        if cid and firstMsgRef.current {
            newEntry = _buildHistoryEntry(
                cid,
                firstMsgRef.current,
                llmStore.chatMessages,
                llmStore.agentTrace,
                llmStore.totalTokenUsage
            );
            llmStore.setSessionHistory(
                _prependHistory(llmStore.sessionHistory, newEntry, cid)
            );
        }
        llmStore.loadSession(msgs, trace, tokenUsage, sid);
        conversationIdRef.current = sid;
        firstMsgRef.current = title;
        sessionIdRef.current = None;
    }

    async def approveToolCall() -> None {
        llmStore.setPendingConfirmation(None);
        if runRef.current {
            runRef.current.approve();
        }
    }

    async def denyToolCall() -> None {
        llmStore.setPendingConfirmation(None);
        if runRef.current {
            runRef.current.deny();
        }
    }

    async def abortAgent() -> None {
        if runRef.current {
            runRef.current.abort();
            runRef.current = None;
        }
        llmStore.setPendingConfirmation(None);
        llmStore.setAgentStatus("");
        llmStore.clearStreamingContent();
        llmStore.setAgentRunning(False);
    }

    return {
        "runAgentLoop": runAgentLoop,
        "newSession": newSession,
        "deleteCurrentSession": deleteCurrentSession,
        "deleteHistorySession": deleteHistorySession,
        "loadSession": loadSession,
        "abortAgent": abortAgent,
        "approveToolCall": approveToolCall,
        "denyToolCall": denyToolCall
    };
}
