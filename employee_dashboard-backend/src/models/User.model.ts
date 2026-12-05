import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface UserAttributes {
  id: number;
  email: string;
  password_hash: string;
  role_id: number;
  branch_id?: number | null;
  created_by_user_id?: number | null;
  must_change_password: boolean;
  is_locked: boolean;
  locked_at?: Date | null;
  lock_reason?: string | null;
  super_admin_slot?: number | null;
  dashboard_access: 'admin' | 'employee' | 'both';
  is_active: boolean;
  last_login_at?: Date | null;
  active_session_id?: string | null;
  refresh_token_hash?: string | null;
  reset_token?: string | null;
  reset_token_expires?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type UserCreationAttributes = Optional<
  UserAttributes,
  | 'id'
  | 'branch_id'
  | 'created_by_user_id'
  | 'must_change_password'
  | 'is_locked'
  | 'locked_at'
  | 'lock_reason'
  | 'super_admin_slot'
  | 'dashboard_access'
  | 'is_active'
  | 'last_login_at'
  | 'active_session_id'
  | 'refresh_token_hash'
  | 'reset_token'
  | 'reset_token_expires'
>;

export class User extends Model<UserAttributes, UserCreationAttributes> implements UserAttributes {
  public id!: number;
  public email!: string;
  public password_hash!: string;
  public role_id!: number;
  public branch_id?: number | null;
  public created_by_user_id?: number | null;
  public must_change_password!: boolean;
  public is_locked!: boolean;
  public locked_at?: Date | null;
  public lock_reason?: string | null;
  public super_admin_slot?: number | null;
  public dashboard_access!: 'admin' | 'employee' | 'both';
  public is_active!: boolean;
  public last_login_at?: Date | null;
  public active_session_id?: string | null;
  public refresh_token_hash?: string | null;
  public reset_token?: string | null;
  public reset_token_expires?: Date | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof User {
    User.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        email: { type: DataTypes.STRING(150), allowNull: false, unique: true },
        password_hash: { type: DataTypes.STRING(255), allowNull: false },
        role_id: { type: DataTypes.INTEGER, allowNull: false },
        branch_id: { type: DataTypes.INTEGER, allowNull: true },
        created_by_user_id: { type: DataTypes.INTEGER, allowNull: true },
        must_change_password: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        is_locked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        locked_at: { type: DataTypes.DATE, allowNull: true },
        lock_reason: { type: DataTypes.STRING(300), allowNull: true },
        super_admin_slot: { type: DataTypes.TINYINT, allowNull: true, unique: true },
        dashboard_access: {
          type: DataTypes.ENUM('admin', 'employee', 'both'),
          allowNull: false,
          defaultValue: 'employee',
        },
        is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        last_login_at: { type: DataTypes.DATE, allowNull: true },
        active_session_id: { type: DataTypes.STRING(64), allowNull: true },
        refresh_token_hash: { type: DataTypes.STRING(255), allowNull: true },
        reset_token: { type: DataTypes.STRING(255), allowNull: true },
        reset_token_expires: { type: DataTypes.DATE, allowNull: true },
      },
      { sequelize, tableName: 'users', timestamps: true }
    );
    return User;
  }
}

export default User;
