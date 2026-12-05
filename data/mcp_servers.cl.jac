"""Central MCP server registry – add new servers in data/mcp_servers_data.js."""

cl import from .mcp_servers_data { MCP_SERVERS }

def:pub getMcpServers -> list {
    return MCP_SERVERS;
}
