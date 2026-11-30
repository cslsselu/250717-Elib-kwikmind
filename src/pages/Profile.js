import React, { useEffect, useState } from "react";
import { Badge, Button, Card, Form, Spinner } from "react-bootstrap";
import { sendEmailVerification, updateProfile } from "firebase/auth";
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { toast } from "react-toastify";

import { auth, db } from "../firebase";
import { useAuth } from "../auth/useAuth";
import "../Profile.css";

const RECENT_ACTIVITY_COUNT = 10;

/*
 * Firestore "date" is a Timestamp; older docs may hold a string or nothing.
 */
const formatDate = (value) => {
  if (!value) return "—";
  const date = value.toDate ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

const initialsFor = (name, email) => {
  const source = (name || email || "?").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
};

const signInMethodLabel = (user) => {
  const ids = (user?.providerData || []).map((p) => p.providerId);
  if (ids.includes("google.com")) return "Google";
  if (ids.includes("password")) return "Email & password";
  return "—";
};

function Profile({ onNameChange }) {
  const { user } = useAuth();

  const [userDoc, setUserDoc] = useState(null); // { id, ...data }
  const [loadingProfile, setLoadingProfile] = useState(true);

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [savingName, setSavingName] = useState(false);

  const [activity, setActivity] = useState([]);
  const [activityAvailable, setActivityAvailable] = useState(true);

  const displayName = userDoc?.name || user?.displayName || "";

  /*
   * Load the user's Firestore record (name, role, approval, join date).
   */
  useEffect(() => {
    if (!user?.email) {
      setLoadingProfile(false);
      return;
    }

    let live = true;

    (async () => {
      try {
        const snapshot = await getDocs(
          query(
            collection(db, process.env.REACT_APP_ADMIN_USERS),
            where("email", "==", user.email),
            limit(1)
          )
        );

        if (!live) return;

        if (!snapshot.empty) {
          const d = snapshot.docs[0];
          setUserDoc({ id: d.id, ...d.data() });
        }
      } catch (error) {
        console.error("Failed to load profile:", error);
        if (live) toast.error("Unable to load your profile.");
      } finally {
        if (live) setLoadingProfile(false);
      }
    })();

    return () => {
      live = false;
    };
  }, [user?.email]);

  /*
   * Load recent activity from the logs collection.
   * Hidden entirely if the logs can't be read (e.g. security rules).
   */
  useEffect(() => {
    if (!user?.email || !process.env.REACT_APP_ADMIN_LOG) {
      setActivityAvailable(false);
      return;
    }

    let live = true;

    (async () => {
      try {
        // No orderBy so this doesn't need a composite index;
        // timestamps are sorted client-side instead.
        const snapshot = await getDocs(
          query(
            collection(db, process.env.REACT_APP_ADMIN_LOG),
            where("email", "==", user.email)
          )
        );

        if (!live) return;

        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort(
            (a, b) =>
              (new Date(b.timestamp).getTime() || 0) -
              (new Date(a.timestamp).getTime() || 0)
          )
          .slice(0, RECENT_ACTIVITY_COUNT);

        setActivity(items);
      } catch (error) {
        console.warn("Activity log unavailable:", error);
        if (live) setActivityAvailable(false);
      }
    })();

    return () => {
      live = false;
    };
  }, [user?.email]);

  /*
   * Name editing
   */
  const startEditingName = () => {
    setNameInput(displayName);
    setEditingName(true);
  };

  const saveName = async (e) => {
    e.preventDefault();

    const trimmed = nameInput.trim();

    if (!trimmed) {
      toast.error("Name cannot be empty.");
      return;
    }

    if (trimmed.length > 60) {
      toast.error("Name must be 60 characters or fewer.");
      return;
    }

    setSavingName(true);

    try {
      await updateProfile(auth.currentUser, { displayName: trimmed });

      if (userDoc?.id) {
        await updateDoc(
          doc(db, process.env.REACT_APP_ADMIN_USERS, userDoc.id),
          { name: trimmed }
        );
      }

      setUserDoc((old) => (old ? { ...old, name: trimmed } : old));
      localStorage.setItem("name", trimmed);
      onNameChange?.(trimmed);
      setEditingName(false);
      toast.success("Name updated.");
    } catch (error) {
      console.error("Failed to update name:", error);
      toast.error("Unable to update your name. Please try again.");
    } finally {
      setSavingName(false);
    }
  };

  const resendVerification = async () => {
    try {
      await sendEmailVerification(auth.currentUser);
      toast.info("Verification email sent.");
    } catch (error) {
      toast.error("Unable to send verification email.");
    }
  };

  if (!user || loadingProfile) {
    return (
      <div className="profile-page profile-loading">
        <Spinner animation="border" role="status" />
      </div>
    );
  }

  const isAdmin = userDoc?.isAdmin === true;
  const isApproved = userDoc?.isApproved === true;

  return (
    <div className="profile-page">
      {/* ===== HEADER ===== */}
      <Card className="profile-card profile-header mt-5">
        <Card.Body className="profile-header-body">
          {user.photoURL ? (
            <img
              className="profile-avatar"
              src={user.photoURL}
              alt=""
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="profile-avatar profile-avatar-initials">
              {initialsFor(displayName, user.email)}
            </div>
          )}

          <div className="profile-header-text">
            {editingName ? (
              <Form onSubmit={saveName} className="profile-name-form">
                <Form.Control
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={60}
                  autoFocus
                  aria-label="Display name"
                />
                <Button type="submit" size="sm" disabled={savingName}>
                  {savingName ? "Saving..." : "Save"}
                </Button>
                <Button
                  size="sm"
                  variant="outline-secondary"
                  onClick={() => setEditingName(false)}
                  disabled={savingName}
                >
                  Cancel
                </Button>
              </Form>
            ) : (
              <div className="profile-name-row">
                <h2 className="profile-name">{displayName || "Unnamed user"}</h2>
                <Button
                  size="sm"
                  variant="link"
                  className="profile-edit-link"
                  onClick={startEditingName}
                >
                  Edit
                </Button>
              </div>
            )}

            <div className="profile-email">{user.email}</div>

            <div className="profile-badges">
              <Badge bg={isAdmin ? "dark" : "secondary"}>
                {isAdmin ? "Admin" : "Member"}
              </Badge>
              <Badge bg={isApproved ? "success" : "warning"} text={isApproved ? undefined : "dark"}>
                {isApproved ? "Approved" : "Pending approval"}
              </Badge>
            </div>
          </div>
        </Card.Body>
      </Card>

      {/* ===== ACCOUNT DETAILS ===== */}
      <Card className="profile-card">
        <Card.Header as="h5">Account details</Card.Header>
        <Card.Body>
          <dl className="profile-details">
            <dt>Email</dt>
            <dd>
              {user.email}{" "}
              {user.emailVerified ? (
                <Badge bg="success" pill>
                  Verified
                </Badge>
              ) : (
                <>
                  <Badge bg="warning" text="dark" pill>
                    Not verified
                  </Badge>{" "}
                  <Button
                    size="sm"
                    variant="link"
                    className="p-0"
                    onClick={resendVerification}
                  >
                    Resend email
                  </Button>
                </>
              )}
            </dd>

            <dt>Sign-in method</dt>
            <dd>{signInMethodLabel(user)}</dd>

            <dt>Account status</dt>
            <dd>
              {isApproved
                ? "Approved — you have full library access."
                : "Waiting for an admin to approve your account."}
            </dd>

            <dt>Member since</dt>
            <dd>
              {formatDate(user.metadata?.creationTime)}
            </dd>

            <dt>Last sign-in</dt>
            <dd>{formatDate(user.metadata?.lastSignInTime)}</dd>
          </dl>
        </Card.Body>
      </Card>

      {/* ===== RECENT ACTIVITY ===== */}
      {activityAvailable && !isAdmin && (
        <Card className="profile-card">
          <Card.Header as="h5">Recent activity</Card.Header>
          <Card.Body>
            {activity.length === 0 ? (
              <p className="mb-0 text-muted">No activity yet.</p>
            ) : (
              <ul className="profile-activity">
                {activity.map((item) => (
                  <li key={item.id}>
                    <span className="profile-activity-type">{item.type}</span>
                    {item.remarks && (
                      <span className="profile-activity-remarks">
                        {item.remarks}
                      </span>
                    )}
                    <span className="profile-activity-time">
                      {item.timestamp}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card.Body>
        </Card>
      )}
    </div>
  );
}

export default Profile;
