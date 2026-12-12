import React from "react";
import {
  AppBar,
  Toolbar,
  IconButton,
  Typography,
  Box,
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import AnchorIcon from "@mui/icons-material/Anchor";
import AccountMenu from "../auth/AccountMenu";
import NotificationBell from "./NotificationBell";

interface DashboardAppBarProps {
  drawerOpen: boolean;
  toggleDrawer: () => void;
  currentView: string;
  viewMode: "cards" | "table" | "kanban" | "admin" | "network" | "companies" | "myday" | "knowledge" | "reports" | "projects";
  hostedWorkspace?: boolean;
  onOpenTicket?: (ticketId: number) => void;
}

const DashboardAppBar: React.FC<DashboardAppBarProps> = ({
  toggleDrawer,
  currentView,
  onOpenTicket,
  hostedWorkspace,
}) => {
  // Dynamically set the title based on the current view
  const getTitle = () => {
    switch (currentView) {
      case "tickets":
        return "Tickets";
      case "myTickets":
        return "My Tickets";
      case "admin":
        return hostedWorkspace ? "Staff access" : "Admin";
      case "network":
        return "Devices";
      case "companies":
        return "Companies";
      case "myday":
        return "TIME calendar";
      case "projects":
        return "Projects";
      case "reports":
        return "Reports";
      case "knowledge":
        return "Knowledge Base";
      case "kanban":
        return "Kanban Board";
      default:
        return "Dashboard";
    }
  };

  return (
    <AppBar
      position="fixed"
      sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}
    >
      <Toolbar>
        <IconButton
          color="inherit"
          edge="start"
          onClick={toggleDrawer}
          sx={{ mr: 2 }}
        >
          <MenuIcon />
        </IconButton>
        <AnchorIcon fontSize="small" sx={{ mr: 1, opacity: 0.85 }} />
        <Typography variant="h6" noWrap>
          {getTitle()}
        </Typography>
        <Box sx={{ flexGrow: 1 }} />
        <NotificationBell onOpenTicket={onOpenTicket} live={!hostedWorkspace} />
        <AccountMenu />
      </Toolbar>
    </AppBar>
  );
};

export default DashboardAppBar;
