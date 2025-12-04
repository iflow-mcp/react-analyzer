#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { analyzeReactFile } from "./index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import * as fs from "fs";
import * as path from "path";

// Function to list all jsx/tsx files under given folder
function listReactFiles(folderPath: string): string[] {
  const reactFiles: string[] = [];

  function scanDirectory(directory: string) {
    try {
      const entries = fs.readdirSync(directory, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);

        if (entry.isDirectory() && !entry.name.startsWith(".")) {
          scanDirectory(fullPath);
        } else if (
          entry.isFile() &&
          (entry.name.endsWith(".jsx") || entry.name.endsWith(".tsx"))
        ) {
          reactFiles.push(fullPath);
        }
      }
    } catch (error) {
      console.error(`Error scanning directory ${directory}: ${error}`);
    }
  }

  if (fs.existsSync(folderPath)) {
    scanDirectory(folderPath);
  }
  return reactFiles;
}

// Function to analyze a React file
function analyzeReactFileContents(filePath: string): any {
  try {
    const fileContent = fs.readFileSync(filePath, "utf8");
    const fileName = path.basename(filePath);
    return analyzeReactFile(fileName, fileContent);
  } catch (error) {
    console.error(`Error analyzing file ${filePath}: ${error}`);
    return null;
  }
}

// Function to generate markdown from analysis result
function generateComponentMarkdown(analysisResult: any): string {
  if (
    !analysisResult ||
    !analysisResult.components ||
    analysisResult.components.length === 0
  ) {
    return "**No components found**";
  }

  let markdown = "";

  for (const component of analysisResult.components) {
    markdown += `## ${component.name}\n\n`;

    if (component.wrapperFn) {
      markdown += `*Wrapped with: ${component.wrapperFn}*\n\n`;
    }

    markdown += "### Props\n\n";

    if (!component.props || Object.keys(component.props).length === 0) {
      markdown += "*No props*\n\n";
    } else {
      markdown += "| Prop | Type | Optional | Default |\n";
      markdown += "|------|------|----------|---------|\n";

      for (const [propName, propDetails] of Object.entries(component.props)) {
        const type = formatPropType(propDetails);
        // @ts-ignore
        const optional = propDetails.optional ? "✓" : "✗";
        // @ts-ignore
        const defaultValue = propDetails.defaultValue
          ? // @ts-ignore
            `\`${propDetails.defaultValue}\``
          : "";

        markdown += `| \`${propName}\` | ${type} | ${optional} | ${defaultValue} |\n`;
      }

      markdown += "\n";
    }
  }

  return markdown;
}

// Helper function to format prop types for markdown
function formatPropType(propDetails: any): string {
  const { type } = propDetails;

  if (type === "array" && propDetails.elementType) {
    return `${type}<${formatPropType(propDetails.elementType)}>`;
  } else if (type === "object" && propDetails.props) {
    return propDetails.typeName ? `\`${propDetails.typeName}\`` : "`object`";
  } else if (type === "function") {
    return "`function`";
  }

  return `\`${type}\``;
}

// Function to generate documentation for all components in a folder
function generateProjectDocs(folderPath: string): string {
  const reactFiles = listReactFiles(folderPath);

  if (reactFiles.length === 0) {
    return `# React Components\n\nNo React components found in ${folderPath}.`;
  }

  let markdown = `# React Components Analysis\n\n`;

  for (const filePath of reactFiles) {
    const relativePath = path.relative(process.cwd(), filePath);
    markdown += `\n---\n\n# File: ${relativePath}\n\n`;

    const analysis = analyzeReactFileContents(filePath);
    if (analysis) {
      markdown += generateComponentMarkdown(analysis);
    } else {
      markdown += "*Error analyzing file*\n\n";
    }
  }

  return markdown;
}

const server = new Server(
  {
    name: "react-analyzer",
    version: "1.0.0",
  },
  {
    capabilities: {
      logging: {},
      tools: {},
    },
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "analyze-react-code",
        description:
          "Analyze given React component source code and extract its components and props",
        inputSchema: {
          type: "object",
          properties: {
            code: { 
              type: "string",
              description: "React component source code to analyze"
            },
            filename: {
              type: "string", 
              description: "Optional filename for the code (defaults to 'component.tsx')"
            },
          },
          required: ["code"],
        },
      },
      {
        name: "analyze-react-file",
        description:
          "Analyze a React component file and extract its components and props",
        inputSchema: {
          type: "object",
          properties: {
            filepath: { 
              type: "string",
              description: "Path to the React component file to analyze"
            },
          },
          required: ["filepath"],
        },
      },
      {
        name: "analyze-project-folder",
        description:
          "Generate documentation for all React components in a project folder",
        inputSchema: {
          type: "object",
          properties: {
            folderPath: { 
              type: "string",
              description: "Path to the project folder to analyze"
            },
          },
          required: ["folderPath"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name === "analyze-react-code") {
    const args = request.params.arguments as any;
    const code = args.code as string;
    const filename = args.filename || "component.tsx";
    
    try {
      const result = analyzeReactFile(filename, code);
      return { 
        content: [{
          type: "text",
          text: JSON.stringify(result, null, 2)
        }]
      };
    } catch (error) {
      throw new McpError(ErrorCode.InternalError, `Analysis failed: ${error}`);
    }
  }

  if (request.params.name === "analyze-react-file") {
    const args = request.params.arguments as any;
    const filepath = args.filepath as string;
    
    try {
      if (!fs.existsSync(filepath)) {
        throw new McpError(ErrorCode.InvalidParams, `File not found: ${filepath}`);
      }
      
      const result = analyzeReactFileContents(filepath);
      if (!result) {
        throw new McpError(ErrorCode.InternalError, `Failed to analyze file: ${filepath}`);
      }
      
      return { 
        content: [{
          type: "text",
          text: JSON.stringify(result, null, 2)
        }]
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(ErrorCode.InternalError, `Analysis failed: ${error}`);
    }
  }

  if (request.params.name === "analyze-project-folder") {
    const args = request.params.arguments as any;
    const folderPath = args.folderPath as string;
    
    try {
      if (!fs.existsSync(folderPath)) {
        throw new McpError(ErrorCode.InvalidParams, `Folder not found: ${folderPath}`);
      }
      
      const docs = generateProjectDocs(folderPath);
      return { 
        content: [{
          type: "text",
          text: docs
        }]
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(ErrorCode.InternalError, `Analysis failed: ${error}`);
    }
  }

  throw new McpError(ErrorCode.MethodNotFound, "Tool not found");
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Start the server
main().catch(console.error);